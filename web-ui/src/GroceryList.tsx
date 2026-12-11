import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addItem,
  changeItem,
  finishList,
  type GroceryItem,
  householdQuery,
  listQuery,
  type ListResponse,
  removeItem,
} from "./api";
import { readForm } from "./Field";
import { Icon } from "./Icon";
import { Prices } from "./Prices";
import { useListTab } from "./useListTab";

const REFRESH = 10_000; // Shows what others in the household change.

interface Change {
  save: () => Promise<unknown>;
  /** What the list looks like afterwards, to show it without waiting. */
  preview?: (items: GroceryItem[]) => GroceryItem[];
  /** Runs if it couldn't be saved. */
  onFail?: () => void;
}

/** The household's list, where everything can be changed. */
export function GroceryList() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useListTab();
  const hasOthers = (useQuery(householdQuery).data?.household?.members.length ?? 0) > 1;
  const { data, error: loadError } = useQuery({ ...listQuery, refetchInterval: REFRESH });
  const { mutate, error, isPending } = useMutation({
    mutationKey: ["change-list"],
    // One after the other, so that quick taps can't arrive in the wrong order.
    scope: { id: "list" },
    mutationFn: ({ save }: Change) => save(),
    onMutate: async ({ preview }) => {
      await queryClient.cancelQueries(listQuery);
      if (!preview) return;
      queryClient.setQueryData(
        listQuery.queryKey,
        (old?: ListResponse) => old && { items: preview(old.items) },
      );
    },
    onError: (_error, { onFail }) => onFail?.(),
    onSettled: () => {
      // Only after the last change, or the list would jump back for a moment.
      if (queryClient.isMutating({ mutationKey: ["change-list"] }) === 1) {
        return queryClient.invalidateQueries(listQuery);
      }
    },
  });

  const change = (item: GroceryItem, changes: Partial<Pick<GroceryItem, "quantity" | "checked">>) =>
    mutate({
      save: () => changeItem(item.id, changes),
      preview: (items) => items.map((old) => (old.id === item.id ? { ...old, ...changes } : old)),
    });
  const remove = (item: GroceryItem) =>
    mutate({
      save: () => removeItem(item.id),
      preview: (items) => items.filter(({ id }) => id !== item.id),
    });

  const problem = error ?? loadError;
  const toBuy = data?.items.filter(({ checked }) => !checked) ?? [];
  const inCart = data?.items.filter(({ checked }) => checked) ?? [];
  const rows = (items: GroceryItem[]) => (
    <ul>
      {items.map((item) => (
        <ItemRow
          key={item.id}
          item={item}
          showAddedBy={hasOthers}
          onChange={(changes) => change(item, changes)}
          onRemove={() => remove(item)}
        />
      ))}
    </ul>
  );

  const shoppingList = (
    <>
      <form
        className="add-item"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const read = readForm(form);
          const item = { name: read("name"), details: read("details") };
          const [nameInput, detailsInput] = form.querySelectorAll("input");
          mutate({
            save: () => addItem(item),
            // Puts it back, unless they're already typing the next one.
            onFail: () => {
              if (nameInput!.value || detailsInput!.value) return;
              nameInput!.value = item.name;
              detailsInput!.value = item.details;
            },
          });
          form.reset();
          nameInput!.focus();
        }}
      >
        <input
          name="name"
          aria-label="Add an item"
          placeholder="Add an item"
          autoComplete="off"
          maxLength={200}
          required
        />
        <button type="submit" className="primary icon" aria-label="Add" title="Add">
          <Icon>
            <path d="M12 5v14M5 12h14" />
          </Icon>
        </button>
        <input
          name="details"
          aria-label="Details"
          placeholder="Details, such as 2%, 1 gallon"
          autoComplete="off"
          maxLength={200}
        />
      </form>
      {data?.items.length === 0 && (
        <div className="empty-list">
          <span className="empty-list-icon">
            <Icon>
              <path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6.2" />
              <circle cx="10" cy="20.5" r="1.2" />
              <circle cx="17" cy="20.5" r="1.2" />
            </Icon>
          </span>
          <p>
            <strong>No items on your list yet.</strong>
          </p>
          <p>Use the chat to add items or add items manually in the input above.</p>
        </div>
      )}

      {toBuy.length > 0 && rows(toBuy)}
      {inCart.length > 0 && (
        <>
          <div className="cart-heading">
            <h2>In the cart</h2>
            <button
              type="button"
              // Stands out once everything is in the cart.
              className={toBuy.length === 0 ? "icon primary" : "icon"}
              aria-label="Finish shopping"
              title="Finish shopping"
              disabled={isPending}
              onClick={() => {
                const question =
                  toBuy.length > 0
                    ? "Finish shopping? What you didn't check off stays on the list."
                    : "Finish shopping and start a new list?";
                if (window.confirm(question)) mutate({ save: finishList });
              }}
            >
              <Icon>
                <path d="M5 8h14l1 13H4zM8.5 8V6.5a3.5 3.5 0 0 1 7 0V8M8.8 14.5l2.3 2.3 4.2-4.3" />
              </Icon>
            </button>
          </div>
          {rows(inCart)}
        </>
      )}
    </>
  );

  return (
    <div className="list">
      <div className="tabs" role="group" aria-label="Show">
        <button type="button" aria-pressed={tab === "list"} onClick={() => setTab("list")}>
          List
        </button>
        <button type="button" aria-pressed={tab === "prices"} onClick={() => setTab("prices")}>
          Prices
        </button>
      </div>
      {problem && <p role="alert">{problem.message}</p>}
      {!data && !problem && <p role="status">Loading…</p>}
      {tab === "prices" ? data && <Prices items={data.items} /> : shoppingList}
    </div>
  );
}
function ItemRow({
  item,
  showAddedBy,
  onChange,
  onRemove,
}: {
  item: GroceryItem;
  showAddedBy: boolean;
  onChange: (changes: { quantity?: number; checked?: boolean }) => void;
  onRemove: () => void;
}) {
  const { name, details, quantity, checked, addedBy } = item;
  return (
    <li className={checked ? "item checked" : "item"}>
      <label>
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange({ checked: event.target.checked })}
        />
        <span>
          <strong>{name}</strong>
          <small>{[details, showAddedBy && addedBy && `Added by ${addedBy}`].filter(Boolean).join(" · ")}</small>
        </span>
      </label>
      <div className="quantity" role="group" aria-label={`How many: ${name}`}>
        {quantity > 1 ? (
          <button
            type="button"
            aria-label="One less"
            onClick={() => onChange({ quantity: quantity - 1 })}
          >
            −
          </button>
        ) : (
          <button type="button" aria-label={`Remove ${name}`} title="Remove" onClick={onRemove}>
            <Icon size={16}>
              <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />
            </Icon>
          </button>
        )}
        <output>{quantity}</output>
        <button
          type="button"
          aria-label="One more"
          disabled={quantity >= 999}
          onClick={() => onChange({ quantity: quantity + 1 })}
        >
          +
        </button>
      </div>
    </li>
  );
}
