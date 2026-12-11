import { compilePrompt } from "../llm/compilePrompt.js";

// What we add to every browser's task, from prompts/. Each is read for every
// trip, so a change to a file counts from the next one.

/** The browser starts with an empty tab, which would otherwise be left open. */
export function tabRule(): string {
  return compilePrompt("browsers/prompts/tabRule.md");
}

/** How to search one store's site with a ready-made script. See storeSearch.ts. */
export function storeSearchRules(site: string, script: string): string {
  return compilePrompt("browsers/prompts/storeSearch.md", { site, script });
}
