import { browserRules } from "../chatEngine/prompt.js";
import { getHousehold, type Member } from "../households/db.js";
import { describeStore } from "../households/describeStore.js";
import { compilePrompt } from "../llm/compilePrompt.js";

/** The AI's instructions, from prompts/system.md. */
export async function householdInstructions(member: Member): Promise<string> {
  const { postalCode, stores } = await getHousehold(member);
  const ctx = {
    today: new Date().toDateString(),
    browserRules: browserRules(),
    postalCode,
    stores: stores.map((store) => ({ id: store.id, description: describeStore(store) })),
  };
  return compilePrompt("householdChat/prompts/system.md", ctx);
}

/**
 * Added to a task for choosing stores, so that later trips open with them selected.
 * Read for each trip, so a change to the file counts from the next one.
 */
export function storeSetupRules(): string {
  return compilePrompt("householdChat/prompts/storeSetupRules.md");
}
