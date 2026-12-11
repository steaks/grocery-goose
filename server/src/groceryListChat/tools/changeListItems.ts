import type { LiveChat } from "../../chatEngine/live.js";
import type { Tool } from "../../chatEngine/tools.js";
import { changeItems } from "../../groceryList/db.js";
import { changeList, readObjects } from "../changeList.js";

export const changeListItemsTool: Tool = {
  definition: {
    name: "change_list_items",
    description:
      "Change things on the grocery list, or mark them as in the cart. Anything left out stays the same.",
    parameters: {
      type: "object",
      properties: {
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "The id from the list." },
              name: { type: "string" },
              details: { type: "string", description: "Replaces all the details. Empty to clear them." },
              quantity: { type: "integer", description: "The new total, not how many more." },
              in_cart: { type: "boolean", description: "Whether they already have it." },
            },
            required: ["id"],
            additionalProperties: false,
          },
        },
      },
      required: ["items"],
      additionalProperties: false,
    },
  },
  run: changeOnList,
};

async function changeOnList(
  chat: LiveChat,
  callId: string,
  input: Record<string, unknown>,
): Promise<void> {
  await changeList(chat, callId, "changed", (householdId) =>
    changeItems(
      householdId,
      readObjects(input.items).map(({ id, name, details, quantity, in_cart: checked }) => ({
        id: String(id),
        name,
        details,
        quantity,
        checked,
      })),
    ),
  );
}
