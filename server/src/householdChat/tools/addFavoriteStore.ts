import type { LiveChat } from "../../chatEngine/live.js";
import type { Tool } from "../../chatEngine/tools.js";
import { addFavoriteStore } from "../../households/db.js";
import { describeStore } from "../../households/describeStore.js";
import { changeStores } from "../changeStores.js";

export const addFavoriteStoreTool: Tool = {
  definition: {
    name: "add_favorite_store",
    description:
      "Check a store's address, then save the store as one of the household's favorites. Nothing is saved if the address isn't found.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Such as Safeway." },
        website: { type: "string", description: "Such as safeway.com." },
        address: {
          type: "string",
          description: "The street address, city and state of their location, without the ZIP code. Leave out if unknown.",
        },
        postal_code: {
          type: "string",
          description: "The store's own ZIP code, not the household's. Leave out if unknown.",
        },
        allow_unverified: {
          type: "boolean",
          description: "Save it even if the address isn't found. Only after trying without this.",
        },
      },
      required: ["name", "website"],
      additionalProperties: false,
    },
  },
  run: addStore,
};

async function addStore(
  chat: LiveChat,
  callId: string,
  input: Record<string, unknown>,
): Promise<void> {
  await changeStores(chat, callId, "added", async (householdId) => {
    const { name, website, address, postal_code: postalCode } = input;
    return describeStore(
      await addFavoriteStore(householdId, {
        name,
        website,
        address,
        postalCode,
        allowUnverified: input.allow_unverified === true,
      }),
    );
  });
}
