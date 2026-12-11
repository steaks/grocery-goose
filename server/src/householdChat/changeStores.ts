import { randomUUID } from "node:crypto";
import { saveToolMessage } from "../chatEngine/db.js";
import { type LiveChat, show } from "../chatEngine/live.js";
import { firstLine } from "../server/errors.js";

/** Makes a change to the favorite stores, and tells the AI and the page what it did. */
export async function changeStores(
  chat: LiveChat,
  callId: string,
  action: "added" | "removed",
  change: (householdId: string) => Promise<string>,
): Promise<void> {
  const id = randomUUID();
  let store: string;
  try {
    if (!chat.householdId) throw new Error("this chat has no household");
    store = await change(chat.householdId);
  } catch (error) {
    return saveToolMessage(chat.id, id, callId, `Error: ${firstLine(error)}`, null);
  }
  const details = { tool: "favorite_stores", action, store } as const;
  await saveToolMessage(chat.id, id, callId, `Done, ${action}: ${store}`, details);
  show(chat, { id, role: "tool", ...details });
}
