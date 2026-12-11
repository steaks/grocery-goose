import { randomUUID } from "node:crypto";
import { type ListDetails, saveToolMessage } from "../../chatEngine/db.js";
import { type LiveChat, show } from "../../chatEngine/live.js";
import type { Tool } from "../../chatEngine/tools.js";
import { firstLine } from "../../server/errors.js";
import {
  describeItem,
  type GroceryItem,
  type ItemPrice,
  listItems,
} from "../../groceryList/db.js";

export const readGroceryListTool: Tool = {
  definition: {
    name: "read_grocery_list",
    description:
      "Read the household's grocery list as it is now: every item with its id, whether it's in the cart, and its latest prices.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  run: readList,
  oldResult:
    "This was the list at an earlier time, left out because it may have changed. Use read_grocery_list to see it now.",
};

async function readList(chat: LiveChat, callId: string): Promise<void> {
  const id = randomUUID();
  let list: GroceryItem[];
  try {
    if (!chat.householdId) throw new Error("this chat has no household");
    list = await listItems(chat.householdId);
  } catch (error) {
    const reason = `Error, so you don't know what's on the list: ${firstLine(error)}`;
    return saveToolMessage(chat.id, id, callId, reason, null);
  }
  const details = { tool: "grocery_list", action: "read", items: [] } satisfies ListDetails;
  const content =
    list.length === 0
      ? "The list is empty."
      : `Everything on the list (${list.length}):\n${list.map(describeListItem).join("\n")}`;
  await saveToolMessage(chat.id, id, callId, content, details);
  show(chat, { id, role: "tool", ...details });
}

/** Such as "- Milk (2%) [id 1] Prices: Safeway $4.09 (2 days ago)". */
function describeListItem(item: GroceryItem): string {
  const prices = item.prices.map(describePrice).join("; ");
  return `- ${describeItem(item)} [id ${item.id}]${prices && ` Prices: ${prices}`}`;
}

/** Such as "Safeway $4.09 (2 days ago)". */
function describePrice({ store, price, memberPrice, pricePer, note, foundAt }: ItemPrice): string {
  const days = Math.floor((Date.now() - Date.parse(foundAt)) / (24 * 60 * 60 * 1000));
  const age = days === 0 ? "today" : `${days} days ago`;
  if (price === null) return `${store} didn't have it: ${note} (${age})`;
  const unit = pricePer === "each" ? "" : `/${pricePer}`;
  const member = memberPrice === null ? "" : `, $${memberPrice.toFixed(2)}${unit} for members`;
  return `${store} $${price.toFixed(2)}${unit}${member}${note ? `, ${note}` : ""} (${age})`;
}
