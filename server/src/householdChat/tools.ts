import type { Tool } from "../chatEngine/tools.js";
import { openFileTool } from "../chatEngine/tools/openFile.js";
import { useBrowserTool } from "../chatEngine/tools/useBrowser.js";
import { storeSetupRules } from "./prompt.js";
import { addFavoriteStoreTool } from "./tools/addFavoriteStore.js";
import { removeFavoriteStoreTool } from "./tools/removeFavoriteStore.js";

/** What the AI can do in this chat. */
export const tools: Tool[] = [
  // One at a time, because each one changes the browser that remembers the stores.
  useBrowserTool({ rules: storeSetupRules, needsProfile: true, parallel: false }),
  openFileTool,
  addFavoriteStoreTool,
  removeFavoriteStoreTool,
];
