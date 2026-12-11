import express, { type Request, type Response } from "express";
import { isId, memberOf } from "../server/http.js";
import { chatBelongsTo, type ChatType } from "./db.js";

// Reads what the page sends to a chat.

export const messageBody = express.json({ limit: "1mb" }); // Messages can be long.

export const readMessage = (req: Request): { text: string; fileIds: string[] } => {
  const { text, fileIds } = req.body ?? {};
  const ids: unknown[] = Array.isArray(fileIds) ? fileIds : [];
  return { text: String(text ?? ""), fileIds: [...new Set(ids)].filter(isId) };
};

/** The chat in the address, if it belongs to the person's household, and is of this type if given. */
export async function readChatId(
  req: Request<Record<string, string>>,
  res: Response,
  type?: ChatType,
): Promise<string> {
  const { id } = req.params;
  if (!isId(id) || !(await chatBelongsTo(id, memberOf(res).householdId, type))) {
    throw new Error("That chat doesn't exist");
  }
  return id;
}
