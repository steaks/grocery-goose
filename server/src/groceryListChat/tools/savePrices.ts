import type { LiveChat } from "../../chatEngine/live.js";
import type { Tool } from "../../chatEngine/tools.js";
import { savePrices } from "../../groceryList/db.js";
import { changeList, readObjects } from "../changeList.js";

export const savePricesTool: Tool = {
  definition: {
    name: "save_prices",
    description:
      "Save what a browser found at one favorite store for things on the grocery list, including what it didn't find. The page shows it on the list.",
    parameters: {
      type: "object",
      properties: {
        store_id: { type: "string", description: "The favorite store's id." },
        prices: {
          type: "array",
          items: {
            type: "object",
            properties: {
              item_id: { type: "string", description: "The item's id from the list." },
              product: {
                type: "string",
                description:
                  "What was found, with its size, such as Lucerne 2% Milk, 1 gal. Leave out if it wasn't found.",
              },
              price: {
                type: "number",
                description:
                  "The regular price in dollars for one of them. For something sold by weight, the price for the amount on the list if it has one. Leave out if it wasn't found.",
              },
              member_price: {
                type: "number",
                description: "The price with the store's card. Leave out if there isn't one.",
              },
              price_per: {
                type: "string",
                description:
                  "Leave out, unless it's sold by weight and the list has no amount. Then the unit, such as lb.",
              },
              url: { type: "string", description: "The product's page." },
              note: {
                type: "string",
                description:
                  "Needed if it wasn't found, or isn't exactly what the list says. A few plain words on why or how, such as: Out of stock. Not sold at this store. Only sold as 18 eggs, not 12. A different brand. If the list doesn't say the size or kind, what you chose. Leave out for an exact match.",
              },
            },
            required: ["item_id"],
            additionalProperties: false,
          },
        },
      },
      required: ["store_id", "prices"],
      additionalProperties: false,
    },
  },
  run: saveFoundPrices,
};

async function saveFoundPrices(
  chat: LiveChat,
  callId: string,
  input: Record<string, unknown>,
): Promise<void> {
  await changeList(chat, callId, "priced", async (householdId) => {
    const prices = readObjects(input.prices).map((found) => ({
      itemId: found.item_id,
      product: found.product,
      url: found.url,
      price: found.price,
      memberPrice: found.member_price,
      pricePer: found.price_per,
      note: found.note,
    }));
    const { store, saved, skipped } = await savePrices(householdId, String(input.store_id), prices);
    const note = skipped ? ` (${skipped} no longer on the list)` : "";
    return [`${store}: ${saved.join(", ")}${note}`];
  });
}
