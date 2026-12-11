import { randomUUID } from "node:crypto";
import { saveToolMessage } from "../db.js";
import { OPEN_FILE } from "../history.js";
import { type LiveChat, show } from "../live.js";
import type { Tool } from "../tools.js";

export const openFileTool: Tool = {
  definition: {
    name: OPEN_FILE,
    description:
      "Look again at a file the person attached earlier in this chat, when you only have a note with its id.",
    parameters: {
      type: "object",
      properties: { file_id: { type: "string", description: "The id from the note." } },
      required: ["file_id"],
      additionalProperties: false,
    },
  },
  run: openFile,
};

async function openFile(
  chat: LiveChat,
  callId: string,
  input: Record<string, unknown>,
): Promise<void> {
  const id = randomUUID();
  const sent = chat.entries.flatMap((entry) => (entry.role === "user" ? entry.files : []));
  const file = sent.find((candidate) => candidate.id === input.file_id);
  if (!file) {
    return saveToolMessage(chat.id, id, callId, "Error: this chat has no file with that id.", null);
  }
  // history.ts adds the contents after this result.
  const details = { tool: OPEN_FILE, fileId: file.id, name: file.name } as const;
  await saveToolMessage(chat.id, id, callId, "Opened. The contents follow.", details);
  show(chat, { id, role: "tool", ...details });
}
