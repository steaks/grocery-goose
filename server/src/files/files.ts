import { randomUUID } from "node:crypto";
import type OpenAI from "openai";
import { getDatabase } from "../db/connection.js";
import { deleteObject, readObject, saveObject } from "./storage.js";

export interface StoredFile {
  id: string;
  name: string;
  type: string;
  size: number;
}

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
export const MAX_TEXT_CHARS = 200_000;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export const isImage = (type: string) => IMAGE_TYPES.includes(type);

export async function createFile(
  name: string,
  declaredType: string,
  data: Buffer,
): Promise<StoredFile> {
  if (data.length === 0) throw new Error("That file is empty");
  const type = detectType(declaredType, data);
  if (!type) throw new Error(`Can't read ${name}. Use a photo, a PDF or a text file.`);
  const file = { id: randomUUID(), name: name.slice(0, 200) || "file", type, size: data.length };
  await saveObject(file.id, data, type);
  await getDatabase().query("INSERT INTO files (id, name, type, size) VALUES ($1, $2, $3, $4)", [
    file.id,
    file.name,
    file.type,
    file.size,
  ]);
  return file;
}

/** Finds a file in one of the household's chats, or one that hasn't been sent yet. */
export async function getFile(id: string, householdId: string): Promise<StoredFile | null> {
  const { rows } = await getDatabase().query<StoredFile>(
    `SELECT f.id, f.name, f.type, f.size FROM files f
     LEFT JOIN messages m ON m.id = f.message_id
     LEFT JOIN chats c ON c.id = m.chat_id
     WHERE f.id = $1 AND (f.message_id IS NULL OR c.household_id = $2)`,
    [id, householdId],
  );
  return rows[0] ?? null;
}

/** Removes a file that was added to a message but never sent. */
export async function discardFile(id: string): Promise<void> {
  const { rowCount } = await getDatabase().query(
    "DELETE FROM files WHERE id = $1 AND message_id IS NULL",
    [id],
  );
  if (rowCount) await deleteObject(id);
}

/** A file in the form the AI reads. */
export async function toModelContent(
  file: StoredFile,
): Promise<OpenAI.ChatCompletionContentPart> {
  const data = await readObject(file.id);
  const url = () => `data:${file.type};base64,${data.toString("base64")}`;
  if (isImage(file.type)) return { type: "image_url", image_url: { url: url() } };
  if (file.type === "application/pdf") {
    return { type: "file", file: { filename: file.name, file_data: url() } };
  }
  const text = data.toString("utf8");
  const cut = text.length > MAX_TEXT_CHARS ? "\n(The rest of the file was left out.)" : "";
  return {
    type: "text",
    text: `File ${JSON.stringify(file.name)}:\n${text.slice(0, MAX_TEXT_CHARS)}${cut}`,
  };
}

function detectType(declared: string, data: Buffer): string | null {
  if (isImage(declared)) return declared;
  if (data.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(data);
    return text.includes("\0") ? null : "text/plain";
  } catch {
    return null;
  }
}
