import { readFileSync } from "node:fs";
import Mustache from "mustache";

const SOURCE_FOLDER = new URL("../", import.meta.url); // src/

/** Reads a .md file, such as "householdChat/prompts/system.md", and fills in its {{values}}. */
export function compilePrompt(path: string, values: object = {}): string {
  const template = readFileSync(new URL(path, SOURCE_FOLDER), "utf8");
  // Mustache is made for web pages, so by default it would turn & into &amp;.
  return Mustache.render(template, values, undefined, { escape: String }).trim();
}
