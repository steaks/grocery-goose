import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { chatsQuery, type GroceryItem, householdQuery, type ItemPrice, startChat } from "./api";
import { Icon } from "./Icon";

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** A price, and not only a note that the store didn't have it. */
type Found = ItemPrice & { price: number };

const isFound = (price?: ItemPrice): price is Found => price != null && price.price !== null;

/** What a member pays. */
const best = ({ price, memberPrice }: Found) => memberPrice ?? price;

const useStores = () => useQuery(householdQuery).data?.household?.stores ?? [];

/** Asks the AI in a new chat, where the browsers can be watched. */
function useCheckPrices(items: GroceryItem[]) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const stores = useStores();
  const complete =
    items.length > 0 && items.every(({ prices }) => prices.length >= stores.length);
  const { mutate, isPending, error } = useMutation({
    mutationFn: () =>
      startChat(
        complete
          ? "Check the prices of everything on my grocery list again, including recent ones"
          : "Check the prices of my grocery list",
        [],
      ),
    onSuccess: async ({ id }) => {
      await navigate({ to: "/chat/$chatId", params: { chatId: id } });
      await queryClient.invalidateQueries(chatsQuery);
    },
  });
  const label = complete ? "Check prices again" : "Check prices";
  const button = (
    <button
      type="button"
      className="quiet check-button"
      aria-label={label}
      title={label}
      aria-busy={isPending}
      disabled={isPending || stores.length === 0 || items.length === 0}
      onClick={() => mutate()}
    >
      <Icon size={18}>
        <path d="M20 12a8 8 0 1 1-2.3-5.7L20 8.5M20 3.5v5h-5" />
      </Icon>
    </button>
  );
  return { button, error };
}

/** What the list costs at each store, also before anything was checked. Checked items open to show what was found. */
export function Prices({ items }: { items: GroceryItem[] }) {
  const stores = useStores();
  const check = useCheckPrices(items);
  const [openId, setOpenId] = useState<string | null>(null);
  const at = (item: GroceryItem, storeId: string) =>
    item.prices.find((price) => price.storeId === storeId);
  const costAt = (item: GroceryItem, storeId: string, amount = best) => {
    const price = at(item, storeId);
    return isFound(price) ? amount(price) * item.quantity : null;
  };
  const add = (some: GroceryItem[], storeId: string, amount = best) =>
    some.reduce((sum, item) => sum + (costAt(item, storeId, amount) ?? 0), 0);

  const checked = items.filter(({ prices }) => prices.length > 0);
  const everywhere = items.filter((item) => stores.every(({ id }) => costAt(item, id) !== null));
  const found = items.filter((item) => item.prices.some(isFound));
  // Totals can't be compared when a store is missing something, so this adds what can be.
  const showShared =
    stores.length > 1 && everywhere.length > 0 && everywhere.length < found.length;
  const oldest = Math.min(
    ...checked.flatMap(({ prices }) => prices.map(({ foundAt }) => Date.parse(foundAt))),
  );

  return (
    <div className="prices">
      {check.error && <p role="alert">{check.error.message}</p>}
      <div className="price-box">
        {check.button}
        <div className="price-table">
          <table>
            <thead>
              <tr>
                <td />
                {stores.map(({ id, name }) => (
                  <th key={id} scope="col">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="sums">
              <tr>
                <th scope="row">Total</th>
                {stores.map(({ id }) => {
                  const total = add(items, id);
                  const regular = add(items, id, ({ price }) => price);
                  const count = items.filter((item) => costAt(item, id) !== null).length;
                  if (count === 0) {
                    return (
                      <td key={id}>
                        <small>{items.some((item) => at(item, id)) ? "None found" : "No prices yet"}</small>
                      </td>
                    );
                  }
                  return (
                    <td key={id}>
                      <strong>{dollars.format(total)}</strong>
                      {regular - total >= 0.005 && <small>{dollars.format(regular)} regular</small>}
                      <small>
                        {count} of {items.length} items
                      </small>
                    </td>
                  );
                })}
              </tr>
              {showShared && (
                <tr>
                  <th scope="row">
                    Same {everywhere.length}
                    <small>Found at every store</small>
                  </th>
                  {stores.map(({ id }) => (
                    <td key={id}>{dollars.format(add(everywhere, id))}</td>
                  ))}
                </tr>
              )}
            </tbody>
            {items.length === 0 && (
              <tbody>
                <tr>
                  <td colSpan={stores.length + 1} className="empty">
                    Your list is empty. Add something to see what it costs.
                  </td>
                </tr>
              </tbody>
            )}
            {items.map((item) => {
              const label = item.quantity > 1 ? `${item.quantity} × ${item.name}` : item.name;
              const isOpen = item.id === openId;
              const hasNotes = item.prices.some(({ note }) => note);
              return (
                <tbody key={item.id}>
                  <tr>
                    <th scope="row">
                      {item.prices.length > 0 ? (
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => setOpenId(isOpen ? null : item.id)}
                        >
                          {label}
                          {hasNotes && <small>See notes</small>}
                        </button>
                      ) : (
                        <span>{label}</span>
                      )}
                    </th>
                    {stores.map(({ id }) => {
                      const cost = costAt(item, id);
                      return (
                        <td key={id}>
                          {cost !== null ? (
                            dollars.format(cost)
                          ) : (
                            <small>{at(item, id) ? "Not found" : "Not checked"}</small>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                  {isOpen && (
                    <tr>
                      <td colSpan={stores.length + 1}>
                        <ItemPrices item={item} />
                      </td>
                    </tr>
                  )}
                </tbody>
              );
            })}
          </table>
        </div>
      </div>
      {checked.length > 0 ? (
        <p>
          With member prices, before tax. Checked since{" "}
          {new Date(oldest).toLocaleDateString([], { month: "short", day: "numeric" })}.
        </p>
      ) : (
        items.length > 0 && (
          <p>Press the refresh button to check prices. It takes a few minutes, and you can watch.</p>
        )
      )}
    </div>
  );
}

/** What was found for one item at each store. */
function ItemPrices({ item }: { item: GroceryItem }) {
  const stores = useStores();
  return (
    <dl>
      {stores.map(({ id, name }) => {
        const price = item.prices.find(({ storeId }) => storeId === id);
        return (
          <div key={id}>
            <dt>{name}</dt>
            {isFound(price) ? (
              <>
                <dd>
                  {price.url ? (
                    <a href={price.url} target="_blank" rel="noreferrer">
                      {price.product}
                    </a>
                  ) : (
                    price.product
                  )}
                </dd>
                <dd>
                  {dollars.format(best(price))} {price.pricePer === "each" ? "each" : `per ${price.pricePer}`}
                  {price.memberPrice !== null && ` with a member card, ${dollars.format(price.price)} without`}
                </dd>
              </>
            ) : (
              <dd>{price ? "Not found" : "Not checked yet"}</dd>
            )}
            {price?.note && <dd className="note">{price.note}</dd>}
          </div>
        );
      })}
    </dl>
  );
}
