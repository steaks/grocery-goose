import type OpenAI from "openai";
import type { Trip } from "../browsers/trip.js";
import { getDatabase, inTransaction } from "../db/connection.js";
import type { StoredFile } from "../files/files.js";
import type { CallInfo } from "../llm/openrouter.js";

/** What the page shows for a browser trip the AI asked for. */
export interface TripDetails {
  tool: "use_browser";
  /** Which website it's for, such as Safeway. Older trips don't have one. */
  label?: string;
  task: string;
  trip: Trip | null;
  error: string | null;
  /** The task with our rules added. Only for the admin page. */
  sentTask?: string;
  /** Browser Use's id for it. Only for the admin page. */
  runId?: string | null;
  /** Browser Use's model. Only for the admin page. Older trips don't have one. */
  model?: string | null;
}

/** What the page shows when the AI looks at an earlier file again. */
export interface OpenFileDetails {
  tool: "open_file";
  fileId: string;
  name: string;
}

/** What the page shows when the AI changes the favorite stores. */
export interface StoreDetails {
  tool: "favorite_stores";
  action: "added" | "removed";
  store: string;
}

/** What the page shows when the AI reads or changes the grocery list. */
export interface ListDetails {
  tool: "grocery_list";
  action: "read" | "added" | "changed" | "removed" | "priced";
  /** What was changed. Empty when it was only read. */
  items: string[];
}

export type ToolDetails = TripDetails | OpenFileDetails | StoreDetails | ListDetails;

/** About the grocery list, or the household's one chat for choosing favorite stores. */
export type ChatType = "groceryList" | "household";

/** Shown and told to the AI for a tool that a restart cut short. */
export const INTERRUPTED = "The server restarted before this finished.";

export interface MessageRow {
  id: string;
  /** Where it comes in the chat. Later messages have higher numbers. */
  position: number;
  role: "user" | "assistant" | "tool";
  content: string | null;
  toolCalls: OpenAI.ChatCompletionMessageFunctionToolCall[] | null;
  toolCallId: string | null;
  details: ToolDetails | null;
  files: StoredFile[];
}

/** With a `type`, the chat must also be of that type. */
export async function chatBelongsTo(
  chatId: string,
  householdId: string,
  type?: ChatType,
): Promise<boolean> {
  const { rowCount } = await getDatabase().query(
    "SELECT 1 FROM chats WHERE id = $1 AND household_id = $2 AND ($3::text IS NULL OR type = $3)",
    [chatId, householdId, type ?? null],
  );
  return rowCount === 1;
}

/** How much of a chat the AI sees. See database/grocerygoose.sql. */
export interface ChatWindow {
  windowStart: number | null;
  tokenScale: number;
}

export interface ChatState extends ChatWindow {
  type: ChatType;
  householdId: string | null;
}

export async function getChatState(chatId: string): Promise<ChatState | null> {
  const { rows } = await getDatabase().query<ChatState>(
    `SELECT type, household_id AS "householdId", window_start::float8 AS "windowStart", token_scale AS "tokenScale"
     FROM chats WHERE id = $1`,
    [chatId],
  );
  return rows[0] ?? null;
}

export async function saveChatWindow(
  chatId: string,
  { windowStart, tokenScale }: ChatWindow,
): Promise<void> {
  await getDatabase().query(
    "UPDATE chats SET window_start = $2, token_scale = $3 WHERE id = $1",
    [chatId, windowStart, tokenScale],
  );
}

export async function listMessages(chatId: string): Promise<MessageRow[]> {
  const { rows } = await getDatabase().query<MessageRow>(
    `SELECT m.id, m.position::float8 AS position, m.role, m.content, m.tool_calls AS "toolCalls",
            m.tool_call_id AS "toolCallId", m.details,
            coalesce(
              (SELECT json_agg(json_build_object(
                        'id', f.id, 'name', f.name, 'type', f.type, 'size', f.size)
                      ORDER BY f.created_at)
               FROM files f WHERE f.message_id = m.id), '[]') AS files
     FROM messages m WHERE m.chat_id = $1 ORDER BY m.position`,
    [chatId],
  );
  return rows;
}

/** Saves a message from the person, starting a new chat if there's no `chatId` yet. */
export async function addUserMessage(message: {
  id: string;
  chat: { id: string } | { householdId: string; type: ChatType };
  text: string;
  fileIds: string[];
}): Promise<{ chatId: string; files: StoredFile[] }> {
  return inTransaction(async (client) => {
    const isNew = "householdId" in message.chat;
    const { rows } = await ("householdId" in message.chat
      ? client.query<{ id: string }>(
          "INSERT INTO chats (title, household_id, type) VALUES ('New chat', $1, $2) RETURNING id",
          [message.chat.householdId, message.chat.type],
        )
      : client.query<{ id: string }>(
          "UPDATE chats SET updated_at = now() WHERE id = $1 RETURNING id",
          [message.chat.id],
        ));
    if (!rows[0]) throw new Error("That chat doesn't exist");
    const chatId = rows[0].id;
    await client.query(
      "INSERT INTO messages (id, chat_id, role, content) VALUES ($1, $2, 'user', $3)",
      [message.id, chatId, message.text],
    );
    const { rows: files } = await client.query<StoredFile>(
      `WITH sent AS (
         UPDATE files SET message_id = $1 WHERE id = ANY($2) AND message_id IS NULL
         RETURNING id, name, type, size, created_at)
       SELECT id, name, type, size FROM sent ORDER BY created_at`,
      [message.id, message.fileIds],
    );
    if (files.length !== message.fileIds.length) {
      throw new Error("A file is no longer available. Remove it and add it again.");
    }
    if (isNew) {
      const title = message.text.replace(/\s+/g, " ") || files[0]!.name;
      await client.query("UPDATE chats SET title = $2 WHERE id = $1", [
        chatId,
        title.length > 60 ? `${title.slice(0, 60).trimEnd()}…` : title,
      ]);
    }
    return { chatId, files };
  });
}

export async function addAssistantMessage(
  chatId: string,
  id: string,
  text: string,
  toolCalls: MessageRow["toolCalls"],
): Promise<void> {
  await getDatabase().query(
    `INSERT INTO messages (id, chat_id, role, content, tool_calls)
     VALUES ($1, $2, 'assistant', $3, $4)`,
    [id, chatId, text, toolCalls && JSON.stringify(toolCalls)],
  );
}

/** Saves a tool's progress, and its result for the AI once there is one. */
export async function saveToolMessage(
  chatId: string,
  id: string,
  toolCallId: string,
  content: string | null,
  details: ToolDetails | null,
): Promise<void> {
  // The live view link lets anyone control the browser, so it isn't kept.
  const saved =
    details?.tool === "use_browser"
      ? { ...details, trip: details.trip && { ...details.trip, liveUrl: null } }
      : details;
  await getDatabase().query(
    `INSERT INTO messages (id, chat_id, role, tool_call_id, content, details)
     VALUES ($1, $2, 'tool', $3, $4, $5)
     ON CONFLICT (id) DO UPDATE SET content = $4, details = $5`,
    // Postgres can't store this character, which a web page could contain.
    [
      id,
      chatId,
      toolCallId,
      content?.replaceAll("\0", "") ?? null,
      saved &&
        JSON.stringify(saved, (_key, value) =>
          typeof value === "string" ? value.replaceAll("\0", "") : value,
        ),
    ],
  );
}

// What the admin page shows about the AI's work. Only tracking.ts uses these.

export type ReplyStatus = "running" | "done" | "failed" | "stopped";

export async function addReply(reply: {
  id: string;
  chatId: string;
  questionId: string;
  memberId: string;
}): Promise<void> {
  await getDatabase().query(
    "INSERT INTO ai_replies (id, chat_id, question_id, member_id) VALUES ($1, $2, $3, $4)",
    [reply.id, reply.chatId, reply.questionId, reply.memberId],
  );
}

export async function finishReply(
  id: string,
  status: ReplyStatus,
  error: string | null,
): Promise<void> {
  await getDatabase().query(
    "UPDATE ai_replies SET status = $2, error = $3, finished_at = now() WHERE id = $1",
    [id, status, error],
  );
}

export async function addCall(call: {
  id: string;
  replyId: string;
  model: string;
  request: object;
}): Promise<void> {
  await getDatabase().query(
    "INSERT INTO ai_calls (id, reply_id, model, request) VALUES ($1, $2, $3, $4)",
    [call.id, call.replyId, call.model, JSON.stringify(call.request)],
  );
}

export async function finishCall(
  id: string,
  info: CallInfo,
  messageId: string,
  error: string | null,
): Promise<void> {
  await getDatabase().query(
    `UPDATE ai_calls
     SET model = $2, generation_id = $3, finish_reason = $4, prompt_tokens = $5,
         cached_tokens = $6, cache_write_tokens = $7, completion_tokens = $8,
         reasoning_tokens = $9, cost_usd = $10, error = $11,
         -- There's no message if the AI didn't write anything.
         message_id = (SELECT id FROM messages WHERE id = $12), finished_at = now()
     WHERE id = $1`,
    [
      id,
      info.model,
      info.generationId,
      info.finishReason,
      info.promptTokens,
      info.cachedTokens,
      info.cacheWriteTokens,
      info.completionTokens,
      info.reasoningTokens,
      info.costUsd,
      error,
      messageId,
    ],
  );
}

/** Most tools only save a message at the end, so this also corrects when it started. */
export async function finishTool(chatId: string, toolCallId: string, ms: number): Promise<void> {
  await getDatabase().query(
    `UPDATE messages
     SET finished_at = now(), created_at = least(created_at, now() - $3 * interval '1 millisecond')
     WHERE chat_id = $1 AND tool_call_id = $2`,
    [chatId, toolCallId, ms],
  );
}

export async function clearOldRequests(days: number): Promise<void> {
  await getDatabase().query(
    `UPDATE ai_calls SET request = NULL
     WHERE request IS NOT NULL AND started_at < now() - $1 * interval '1 day'`,
    [days],
  );
}
