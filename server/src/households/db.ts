import { createHash, randomBytes, randomInt } from "node:crypto";
import type pg from "pg";
import { checkAddress, splitAddress } from "./address.js";
import { clean } from "../util/text.js";
import { getDatabase, inTransaction } from "../db/connection.js";
import { startHouseholdChat } from "../householdChat/db.js";

export interface Store {
  id: string;
  name: string;
  website: string;
  address: string | null;
  postalCode: string | null;
  addressVerified: boolean;
}

/** A household as one of its members sees it. */
export interface Household {
  id: string;
  name: string;
  postalCode: string | null;
  inviteCode: string | null;
  memberId: string;
  members: { id: string; name: string }[];
  stores: Store[];
}

/** The member a browser belongs to. */
export interface Member {
  memberId: string;
  householdId: string;
}

// Leaves out letters and digits that look alike.
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 10;

function createCode(): string {
  return Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)])
    .join("");
}

const cleanCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

function required(value: unknown, message: string): string {
  const words = clean(value);
  if (!words) throw new Error(message);
  return words;
}

/** Returns a secret for the browser to keep. */
async function startSession(client: pg.PoolClient, memberId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await client.query("INSERT INTO member_sessions (token_hash, member_id) VALUES ($1, $2)", [
    hash(token),
    memberId,
  ]);
  return token;
}

/** Creates a user and puts them in the household. Returns the member's id. */
async function insertMember(
  client: pg.PoolClient | pg.Pool,
  householdId: string,
  name: string,
): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `WITH added AS (INSERT INTO users (name) VALUES ($2) RETURNING id)
     INSERT INTO household_members (household_id, user_id)
     SELECT $1::uuid, id FROM added RETURNING id`,
    [householdId, name],
  );
  return rows[0]!.id;
}

/** Creates a household with its first member and its chat for choosing stores. */
export async function createHousehold(input: {
  name: unknown;
  postalCode: unknown;
  memberName: unknown;
}): Promise<{ token: string; chatId: string }> {
  const name = required(input.name, "Give the household a name");
  const memberName = required(input.memberName, "Enter your name");
  // Store setup uses it to find the nearest location of each store.
  const postalCode = clean(input.postalCode, 20);
  if (!postalCode) throw new Error("Enter your ZIP code");
  return inTransaction(async (client) => {
    const { rows } = await client.query<{ id: string }>(
      "INSERT INTO households (name, postal_code) VALUES ($1, $2) RETURNING id",
      [name, postalCode],
    );
    const householdId = rows[0]!.id;
    await client.query("INSERT INTO household_invites (code, household_id) VALUES ($1, $2)", [
      createCode(),
      householdId,
    ]);
    const token = await startSession(client, await insertMember(client, householdId, memberName));
    return { token, chatId: await startHouseholdChat(client, householdId) };
  });
}

/** What someone with an invite code sees before they join. */
export async function getInvite(
  code: string,
): Promise<{ householdId: string; name: string; members: Household["members"] }> {
  const { rows } = await getDatabase().query<{ householdId: string; name: string }>(
    `SELECT h.id AS "householdId", h.name
     FROM household_invites i JOIN households h ON h.id = i.household_id WHERE i.code = $1`,
    [cleanCode(code)],
  );
  const invite = rows[0];
  if (!invite) throw new Error("That invite code doesn't work. Check it, or ask for a new one.");
  return { ...invite, members: await listMembers(invite.householdId) };
}

/** Joins as someone already listed, or as a new member. Returns a session. */
export async function joinHousehold(
  code: string,
  input: { memberId?: unknown; name?: unknown },
): Promise<string> {
  const invite = await getInvite(code);
  if (input.memberId) {
    const member = invite.members.find(({ id }) => id === input.memberId);
    if (!member) throw new Error("That person is no longer in the household");
    return inTransaction((client) => startSession(client, member.id));
  }
  const name = required(input.name, "Enter your name");
  return inTransaction(async (client) =>
    startSession(client, await insertMember(client, invite.householdId, name)),
  );
}

export async function getMember(token: string): Promise<Member | null> {
  const { rows } = await getDatabase().query<Member>(
    `SELECT m.id AS "memberId", m.household_id AS "householdId"
     FROM member_sessions s JOIN household_members m ON m.id = s.member_id
     WHERE s.token_hash = $1`,
    [hash(token)],
  );
  return rows[0] ?? null;
}

export async function endSession(token: string): Promise<void> {
  await getDatabase().query("DELETE FROM member_sessions WHERE token_hash = $1", [hash(token)]);
}

async function listMembers(householdId: string): Promise<Household["members"]> {
  const { rows } = await getDatabase().query<{ id: string; name: string }>(
    `SELECT m.id, u.name
     FROM household_members m JOIN users u ON u.id = m.user_id
     WHERE m.household_id = $1 ORDER BY m.created_at, u.name`,
    [householdId],
  );
  return rows;
}

export async function listStores(householdId: string): Promise<Store[]> {
  const { rows } = await getDatabase().query<Store>(
    `SELECT s.id, s.name, s.website, s.address, s.postal_code AS "postalCode",
            s.address_verified AS "addressVerified"
     FROM household_favorite_stores f JOIN stores s ON s.id = f.store_id
     WHERE f.household_id = $1 ORDER BY f.created_at, s.name`,
    [householdId],
  );
  return rows;
}

export async function getHousehold({ householdId, memberId }: Member): Promise<Household> {
  const { rows } = await getDatabase().query<Pick<Household, "id" | "name" | "postalCode" | "inviteCode">>(
    `SELECT h.id, h.name, h.postal_code AS "postalCode", i.code AS "inviteCode"
     FROM households h LEFT JOIN household_invites i ON i.household_id = h.id WHERE h.id = $1`,
    [householdId],
  );
  const household = rows[0];
  if (!household) throw new Error("That household doesn't exist any more");
  const [members, stores] = await Promise.all([listMembers(householdId), listStores(householdId)]);
  return { ...household, memberId, members, stores };
}

/** The household's saved browser at Browser Use, if it has one yet. */
export async function getBrowserProfile(householdId: string): Promise<string | null> {
  const { rows } = await getDatabase().query<{ id: string | null }>(
    "SELECT browser_profile_id AS id FROM households WHERE id = $1",
    [householdId],
  );
  return rows[0]?.id ?? null;
}

export async function saveBrowserProfile(householdId: string, profileId: string): Promise<void> {
  await getDatabase().query("UPDATE households SET browser_profile_id = $2 WHERE id = $1", [
    householdId,
    profileId,
  ]);
}

export async function updateHousehold(
  householdId: string,
  input: { name: unknown; postalCode: unknown },
): Promise<void> {
  const name = required(input.name, "Give the household a name");
  await getDatabase().query("UPDATE households SET name = $2, postal_code = $3 WHERE id = $1", [
    householdId,
    name,
    clean(input.postalCode, 20),
  ]);
}

export async function addMember(householdId: string, name: unknown): Promise<void> {
  await insertMember(getDatabase(), householdId, required(name, "Enter their name"));
}

/** Also signs them out, and changes the code so they can't use it to come back. */
export async function removeMember(member: Member, id: string): Promise<void> {
  if (id === member.memberId) throw new Error("You can't remove yourself");
  await inTransaction(async (client) => {
    const { rowCount } = await client.query(
      "DELETE FROM household_members WHERE id = $1 AND household_id = $2",
      [id, member.householdId],
    );
    if (rowCount) await replaceCode(client, member.householdId);
  });
}

export async function changeInviteCode(householdId: string): Promise<void> {
  await replaceCode(getDatabase(), householdId);
}

async function replaceCode(client: pg.PoolClient | pg.Pool, householdId: string): Promise<void> {
  await client.query(
    `INSERT INTO household_invites (code, household_id) VALUES ($1, $2)
     ON CONFLICT (household_id) DO UPDATE SET code = excluded.code, created_at = now()`,
    [createCode(), householdId],
  );
}

/** Checks the address first, and only saves one that isn't found if `allowUnverified` is true. */
export async function addFavoriteStore(
  householdId: string,
  input: {
    name: unknown;
    website: unknown;
    address: unknown;
    postalCode: unknown;
    allowUnverified: boolean;
  },
): Promise<Omit<Store, "id">> {
  const name = required(input.name, "Enter the store's name");
  const website = toHost(required(input.website, "Enter the store's website"));
  const { address, postalCode, addressVerified } = await checkLocation(
    clean(input.address),
    clean(input.postalCode, 20),
    input.allowUnverified,
  );
  // Stores are shared, so use the one that's already there if there is one.
  await getDatabase().query(
    `WITH added AS (
       INSERT INTO stores (name, website, address, postal_code, address_verified)
       VALUES ($2, $3, $4, $5, $6)
       ON CONFLICT (website, address, postal_code) DO UPDATE
         SET address_verified = stores.address_verified OR excluded.address_verified
       RETURNING id)
     INSERT INTO household_favorite_stores (household_id, store_id)
     SELECT $1::uuid, id FROM added ON CONFLICT DO NOTHING`,
    [householdId, name, website, address, postalCode, addressVerified],
  );
  return { name, website, address, postalCode, addressVerified };
}

async function checkLocation(
  address: string | null,
  postalCode: string | null,
  allowUnverified: boolean,
): Promise<Pick<Store, "address" | "postalCode" | "addressVerified">> {
  if (!address) return { address, postalCode, addressVerified: false };
  const check = await checkAddress({ address, postalCode });
  if (check.result === "verified") {
    return { address: check.address, postalCode: check.postalCode, addressVerified: true };
  }
  // Not being able to check says nothing about the address.
  if (allowUnverified || check.result === "unavailable") {
    return { ...splitAddress({ address, postalCode }), addressVerified: false };
  }
  throw new Error(
    check.result === "unclear"
      ? `not saved, because that address could be any of these: ${check.matches.join("; ")}`
      : "not saved, because the Census Bureau doesn't know that address",
  );
}

/** Normal chats need at least one favorite store. Throws if there isn't one. */
export async function requireFavoriteStore(householdId: string | null): Promise<void> {
  const { rows } = await getDatabase().query<{ found: boolean }>(
    "SELECT EXISTS (SELECT FROM household_favorite_stores WHERE household_id = $1) AS found",
    [householdId],
  );
  if (!rows[0]?.found) throw new Error("Choose at least one favorite store first");
}

export async function removeFavoriteStore(householdId: string, storeId: string): Promise<void> {
  await getDatabase().query(
    "DELETE FROM household_favorite_stores WHERE household_id = $1 AND store_id = $2",
    [householdId, storeId],
  );
}

/** Turns what someone typed, such as https://www.safeway.com/shop, into safeway.com. */
function toHost(website: string): string {
  const url = /^https?:\/\//i.test(website) ? website : `https://${website}`;
  const host = URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : "";
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) {
    throw new Error("Enter a website such as safeway.com");
  }
  return host;
}
