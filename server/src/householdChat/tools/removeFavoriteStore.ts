import type { LiveChat } from "../../chatEngine/live.js";
import type { Tool } from "../../chatEngine/tools.js";
import { listStores, removeFavoriteStore } from "../../households/db.js";
import { describeStore } from "../../households/describeStore.js";
import { changeStores } from "../changeStores.js";

export const removeFavoriteStoreTool: Tool = {
  definition: {
    name: "remove_favorite_store",
    description: "Remove a store from the household's favorites.",
    parameters: {
      type: "object",
      properties: { store_id: { type: "string", description: "The id from the list." } },
      required: ["store_id"],
      additionalProperties: false,
    },
  },
  run: removeStore,
};

async function removeStore(
  chat: LiveChat,
  callId: string,
  input: Record<string, unknown>,
): Promise<void> {
  await changeStores(chat, callId, "removed", async (householdId) => {
    const store = (await listStores(householdId)).find(({ id }) => id === input.store_id);
    if (!store) throw new Error("there is no favorite store with that id");
    await removeFavoriteStore(householdId, store.id);
    return describeStore(store);
  });
}
