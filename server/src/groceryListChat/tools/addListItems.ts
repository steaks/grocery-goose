import type { LiveChat } from "../../chatEngine/live.js";
import type { Tool } from "../../chatEngine/tools.js";
import { addItems } from "../../groceryList/db.js";
import { changeList, readObjects } from "../changeList.js";

export const addListItemsTool: Tool = {
  definition: {
    name: "add_list_items",
    description: "Add things to the household's grocery list.",
    parameters: {
      type: "object",
      properties: {
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string", description: "Such as Milk." },
              details: {
                type: "string",
                description: "Size, variety or brand, such as 2%, 1 gallon. Leave out if they didn't say.",
              },
              quantity: { type: "integer", description: "How many to buy. 1 if left out." },
            },
            required: ["name"],
            additionalProperties: false,
          },
        },
      },
      required: ["items"],
      additionalProperties: false,
    },
  },
  run: addToList,
};

async function addToList(
  chat: LiveChat,
  callId: string,
  input: Record<string, unknown>,
): Promise<void> {
  const { memberId } = chat;
  await changeList(chat, callId, "added", (householdId) =>
    addItems(
      { householdId, memberId },
      readObjects(input.items).map(({ name, details, quantity }) => ({ name, details, quantity })),
    ),
  );
}
