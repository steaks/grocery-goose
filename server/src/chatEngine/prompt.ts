import { compilePrompt } from "../llm/compilePrompt.js";

/** For the instructions of every chat that can use the browser. From prompts/. */
export function browserRules(): string {
  return compilePrompt("chatEngine/prompts/browserRules.md");
}
