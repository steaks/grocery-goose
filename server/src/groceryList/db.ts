import type pg from "pg";
import { getDatabase, inTransaction } from "../db/connection.js";
import type { Member } from "../households/db.js";
import { clean } from "../util/text.js";

/** What was last found for an item at one of the household's favorite stores. */
export interface ItemPrice {
  storeId: string;
  store: string;
  /** What was found, such as Lucerne 2% Milk, 1 gal. */
  product: string | null;
  url: string | null;
  /** Null if the store didn't have it. */
  price: number | null;
  /** With the store's card. */
  memberPrice: number | null;
  /** "each", or a weight such as "lb". */
  pricePer: string;
  /** Why there's no price, or how the product differs from the list. */
  note: string | null;
  foundAt: string;
}

/** Something on a household's open grocery list. */
export interface GroceryItem {
  id: string;
  name: string;
  details: string | null;
  quantity: number;
  /** Whether it's in the cart. */
  checked: boolean;
  addedBy: string | null;
  prices: ItemPrice[];
}

/** The part of an item that describes it in a sentence. */
type ItemText = Pick<GroceryItem, "name" | "details" | "quantity" | "checked">;

export interface NewItem {
  name: unknown;
  details?: unknown;
  quantity?: unknown;
}

/** What to change. Anything left out stays the same. */
export interface ItemChanges {
  name?: unknown;
  details?: unknown;
  quantity?: unknown;
  checked?: unknown;
}

const MAX_QUANTITY = 999;
const MAX_ITEMS = 100;

/** Such as "2 × Milk (2%, 1 gallon)". */
export const describeItem = ({ name, details, quantity, checked }: ItemText) =>
  (quantity > 1 ? `${quantity} × ` : "") +
  name +
  (details ? ` (${details})` : "") +
  (checked ? ", in the cart" : "");

function readName(value: unknown): string {
  const name = clean(value);
  if (!name) throw new Error("Enter what to buy");
  return name;
}

function readQuantity(value: unknown): number {
  const quantity = Number(value);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
    throw new Error(`The quantity must be a whole number from 1 to ${MAX_QUANTITY}`);
  }
  return quantity;
}

function checkCount(things: unknown[]): void {
  if (things.length === 0) throw new Error("There was nothing to change");
  if (things.length > MAX_ITEMS) throw new Error(`Change up to ${MAX_ITEMS} items at a time`);
}

/** What's on the open list, in the order it was added. */
export async function listItems(householdId: string): Promise<GroceryItem[]> {
  const { rows } = await getDatabase().query<GroceryItem>(
    `SELECT i.id, i.name, i.details, i.quantity, i.checked_at IS NOT NULL AS checked,
            u.name AS "addedBy",
            coalesce(
              (SELECT json_agg(latest) FROM (
                 SELECT DISTINCT ON (p.store_id)
                        p.store_id AS "storeId", s.name AS store, p.product, p.url,
                        p.price::float8 AS price, p.member_price::float8 AS "memberPrice",
                        p.price_per AS "pricePer", p.note, p.found_at AS "foundAt"
                 FROM grocery_prices p
                 JOIN household_favorite_stores f
                   ON f.store_id = p.store_id AND f.household_id = l.household_id
                 JOIN stores s ON s.id = p.store_id
                 WHERE p.item_id = i.id
                 ORDER BY p.store_id, p.found_at DESC) latest), '[]') AS prices
     FROM grocery_lists l
     JOIN grocery_list_items i ON i.list_id = l.id
     LEFT JOIN users u ON u.id = i.added_by
     WHERE l.household_id = $1 AND l.completed_at IS NULL
     ORDER BY i.created_at, i.id`,
    [householdId],
  );
  return rows;
}

/** Finds the open list or starts one, and makes other changes to it wait. */
async function openList(client: pg.PoolClient, householdId: string): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO grocery_lists (household_id) VALUES ($1)
     ON CONFLICT (household_id) WHERE completed_at IS NULL
       DO UPDATE SET household_id = excluded.household_id
     RETURNING id`,
    [householdId],
  );
  return rows[0]!.id;
}

/** Adds all of them or none. Something that's already there gets a higher quantity instead. */
export async function addItems(
  { householdId, memberId }: { householdId: string; memberId: string | null },
  items: NewItem[],
): Promise<string[]> {
  checkCount(items);
  return inTransaction(async (client) => {
    const listId = await openList(client, householdId);
    const added: string[] = [];
    for (const item of items) {
      const name = readName(item.name);
      const details = clean(item.details);
      const quantity = readQuantity(item.quantity ?? 1);
      const { rows } = await client.query<{ quantity: number }>(
        `UPDATE grocery_list_items SET quantity = least(quantity + $4, ${MAX_QUANTITY})
         WHERE list_id = $1 AND checked_at IS NULL AND lower(name) = lower($2)
           AND lower(details) IS NOT DISTINCT FROM lower($3::text)
         RETURNING quantity`,
        [listId, name, details, quantity],
      );
      if (!rows[0]) {
        // clock_timestamp() differs for each item, which keeps them in order.
        await client.query(
          `INSERT INTO grocery_list_items (list_id, name, details, quantity, added_by, created_at)
           VALUES ($1, $2, $3, $4, (SELECT user_id FROM household_members WHERE id = $5),
                   clock_timestamp())`,
          [listId, name, details, quantity, memberId],
        );
      }
      const total = rows[0]?.quantity ?? quantity;
      added.push(describeItem({ name, details, quantity: total, checked: false }));
    }
    return added;
  });
}

/** Changes all of them or none. */
export async function changeItems(
  householdId: string,
  changes: (ItemChanges & { id: string })[],
): Promise<string[]> {
  checkCount(changes);
  return inTransaction(async (client) => {
    const changed: string[] = [];
    for (const { id, name, details, quantity, checked } of changes) {
      if (name !== undefined || details !== undefined) {
        // Prices found for something else no longer fit, but stay in the history.
        await client.query(
          `UPDATE grocery_prices p SET item_id = NULL
           FROM grocery_list_items i JOIN grocery_lists l ON l.id = i.list_id
           WHERE p.item_id = i.id AND i.id = $1 AND l.household_id = $2
             AND (lower(i.name) IS DISTINCT FROM lower(coalesce($3, i.name))
                  OR lower(i.details) IS DISTINCT FROM
                     lower(CASE WHEN $4 THEN $5 ELSE i.details END))`,
          [
            id,
            householdId,
            name === undefined ? null : readName(name),
            details !== undefined,
            clean(details),
          ],
        );
      }
      const { rows } = await client.query<ItemText>(
        `UPDATE grocery_list_items i
         SET name = coalesce($3, i.name),
             details = CASE WHEN $4 THEN $5 ELSE i.details END,
             quantity = coalesce($6, i.quantity),
             checked_at = CASE WHEN $7::boolean IS NULL THEN i.checked_at
                               WHEN $7 THEN coalesce(i.checked_at, now()) END
         FROM grocery_lists l
         WHERE i.id = $1 AND l.id = i.list_id AND l.household_id = $2 AND l.completed_at IS NULL
         RETURNING i.name, i.details, i.quantity, i.checked_at IS NOT NULL AS checked`,
        [
          id,
          householdId,
          name === undefined ? null : readName(name),
          details !== undefined,
          clean(details),
          quantity === undefined ? null : readQuantity(quantity),
          typeof checked === "boolean" ? checked : null,
        ],
      );
      if (!rows[0]) throw new Error("That item is no longer on the list");
      changed.push(describeItem(rows[0]));
    }
    return changed;
  });
}

/** Removes the ones that are still on the list. */
export async function removeItems(householdId: string, ids: string[]): Promise<string[]> {
  checkCount(ids);
  const { rows } = await getDatabase().query<ItemText>(
    `DELETE FROM grocery_list_items i USING grocery_lists l
     WHERE i.id = ANY($1::uuid[]) AND l.id = i.list_id AND l.household_id = $2
       AND l.completed_at IS NULL
     RETURNING i.name, i.details, i.quantity, i.checked_at IS NOT NULL AS checked`,
    [ids, householdId],
  );
  return rows.map(describeItem);
}

export interface NewPrice {
  itemId: unknown;
  product: unknown;
  url: unknown;
  price: unknown;
  memberPrice: unknown;
  pricePer: unknown;
  note: unknown;
}

const isMoney = (value: unknown): value is number =>
  typeof value === "number" && value > 0 && value < 100_000;

/** Only links to the store's own website, because a report could contain any address. */
function readStoreUrl(value: unknown, website: string): string | null {
  if (typeof value !== "string" || !URL.canParse(value)) return null;
  const { protocol, hostname } = new URL(value);
  const isStore = hostname === website || hostname.endsWith(`.${website}`);
  return protocol === "https:" && isStore ? value : null;
}

/** Saves what a browser found at a favorite store. Skips items that are no longer on the list. */
export async function savePrices(
  householdId: string,
  storeId: string,
  prices: NewPrice[],
): Promise<{ store: string; saved: string[]; skipped: number }> {
  checkCount(prices);
  return inTransaction(async (client) => {
    const { rows: stores } = await client.query<{ name: string; website: string }>(
      `SELECT s.name, s.website FROM household_favorite_stores f JOIN stores s ON s.id = f.store_id
       WHERE f.household_id = $1 AND s.id::text = $2`,
      [householdId, storeId],
    );
    const store = stores[0];
    if (!store) throw new Error("there is no favorite store with that id");
    const saved: string[] = [];
    for (const { itemId, product, url, price, memberPrice, pricePer, note } of prices) {
      const productName = clean(product, 300);
      const explanation = clean(note, 300);
      const isFound = productName !== null && isMoney(price);
      if (!isFound && !explanation) {
        throw new Error("each one needs a product and a price, or a note that says why there's none");
      }
      const { rows } = await client.query<{ name: string }>(
        `WITH item AS (
           SELECT i.id, i.name FROM grocery_list_items i JOIN grocery_lists l ON l.id = i.list_id
           WHERE i.id::text = $1 AND l.household_id = $2 AND l.completed_at IS NULL),
         added AS (
           INSERT INTO grocery_prices
             (store_id, item_id, product, url, price, member_price, price_per, note)
           SELECT $3::uuid, id, $4, $5, $6, $7, $8, $9 FROM item)
         SELECT name FROM item`,
        [
          String(itemId),
          householdId,
          storeId,
          isFound ? productName : null,
          isFound ? readStoreUrl(url, store.website) : null,
          isFound ? price : null,
          // Some sites repeat the regular price as the member price.
          isFound && isMoney(memberPrice) && memberPrice < price ? memberPrice : null,
          clean(pricePer, 20) ?? "each",
          explanation,
        ],
      );
      if (rows[0]) saved.push(rows[0].name);
    }
    if (saved.length === 0) throw new Error("none of those are on the list");
    return { store: store.name, saved, skipped: prices.length - saved.length };
  });
}

/** Closes the list after shopping. What wasn't bought moves to the next one. */
export async function finishList({ householdId }: Member): Promise<void> {
  await inTransaction(async (client) => {
    const { rows: lists } = await client.query<{ id: string }>(
      "SELECT id FROM grocery_lists WHERE household_id = $1 AND completed_at IS NULL FOR UPDATE",
      [householdId],
    );
    const listId = lists[0]?.id;
    const { rows } = await client.query<{ bought: number; left: number }>(
      `SELECT count(checked_at)::int AS bought, (count(*) - count(checked_at))::int AS left
       FROM grocery_list_items WHERE list_id = $1`,
      [listId],
    );
    const { bought, left } = rows[0]!;
    if (!listId || bought === 0) throw new Error("Check off what you bought first");
    await client.query("UPDATE grocery_lists SET completed_at = now() WHERE id = $1", [listId]);
    if (left > 0) {
      await client.query(
        "UPDATE grocery_list_items SET list_id = $2 WHERE list_id = $1 AND checked_at IS NULL",
        [listId, await openList(client, householdId)],
      );
    }
  });
}
