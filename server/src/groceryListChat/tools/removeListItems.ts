import type { LiveChat } from "../../chatEngine/live.js";
import type { Tool } from "../../chatEngine/tools.js";
import { removeItems } from "../../groceryList/db.js";
import { changeList } from "../changeList.js";

export const removeListItemsTool: Tool = {
  definition: {
    name: "remove_list_items",
    description: "Remove things from the grocery list.",
    parameters: {
      type: "object",
      properties: {
        ids: { type: "array", items: { type: "string" }, description: "The ids from the list." },
      },
      required: ["ids"],
      additionalProperties: false,
    },
  },
  run: removeFromList,
};

async function removeFromList(
  chat: LiveChat,
  callId: string,
  input: Record<string, unknown>,
): Promise<void> {
  await changeList(chat, callId, "removed", async (householdId) => {
    const removed = await removeItems(householdId, Array.isArray(input.ids) ? input.ids.map(String) : []);
    if (removed.length === 0) throw new Error("none of those are on the list");
    return removed;
  });
}
