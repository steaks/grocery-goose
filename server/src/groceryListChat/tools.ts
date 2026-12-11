import { describeStoreSearch } from "../browsers/storeSearch.js";
import type { Tool } from "../chatEngine/tools.js";
import { openFileTool } from "../chatEngine/tools/openFile.js";
import { useBrowserTool } from "../chatEngine/tools/useBrowser.js";
import { lookupRules } from "./prompt.js";
import { addListItemsTool } from "./tools/addListItems.js";
import { changeListItemsTool } from "./tools/changeListItems.js";
import { readGroceryListTool } from "./tools/readGroceryList.js";
import { removeListItemsTool } from "./tools/removeListItems.js";
import { savePricesTool } from "./tools/savePrices.js";

/** What the AI can do in this chat. */
export const tools: Tool[] = [
  useBrowserTool({
    rules: (task) => lookupRules() + describeStoreSearch(task),
    needsProfile: false,
    parallel: true,
  }),
  openFileTool,
  readGroceryListTool,
  addListItemsTool,
  changeListItemsTool,
  removeListItemsTool,
  savePricesTool,
];
