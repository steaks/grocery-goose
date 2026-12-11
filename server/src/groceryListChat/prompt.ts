import { browserRules } from "../chatEngine/prompt.js";
import { getHousehold, type Member } from "../households/db.js";
import { describeStore } from "../households/describeStore.js";
import { compilePrompt } from "../llm/compilePrompt.js";

/** The AI's instructions, from prompts/system.md. */
export async function groceryListInstructions(member: Member): Promise<string> {
  const { postalCode, stores } = await getHousehold(member);
  const ctx = {
    today: new Date().toDateString(),
    browserRules: browserRules(),
    hasDetails: Boolean(postalCode) || stores.length > 0,
    postalCode,
    stores: stores.map((store) => ({ id: store.id, description: describeStore(store) })),
  };
  return compilePrompt("groceryListChat/prompts/system.md", ctx);
}

/**
 * Added to a task that looks something up, to avoid paying for steps that aren't needed.
 * Read for each trip, so a change to the file counts from the next one.
 */
export function lookupRules(): string {
  return compilePrompt("groceryListChat/prompts/lookupRules.md");
}
