import { randomUUID } from "node:crypto";
import { type ListDetails, saveToolMessage } from "../chatEngine/db.js";
import { type LiveChat, show } from "../chatEngine/live.js";
import { firstLine } from "../server/errors.js";

// Shared by the tools that change the grocery list.

/** Makes a change, and tells the AI and the page what it did. */
export async function changeList(
  chat: LiveChat,
  callId: string,
  action: ListDetails["action"],
  change: (householdId: string) => Promise<string[]>,
): Promise<void> {
  const id = randomUUID();
  let items: string[];
  try {
    if (!chat.householdId) throw new Error("this chat has no household");
    items = await change(chat.householdId);
  } catch (error) {
    const reason = `Error, so the list is unchanged: ${firstLine(error)}`;
    return saveToolMessage(chat.id, id, callId, reason, null);
  }
  const details = { tool: "grocery_list", action, items } as const;
  await saveToolMessage(chat.id, id, callId, `Done, ${action}: ${items.join("; ")}`, details);
  show(chat, { id, role: "tool", ...details });
}

export const readObjects = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((item) => item && typeof item === "object") : [];
