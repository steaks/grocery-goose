import type OpenAI from "openai";
import type { Trip } from "../browsers/trip.js";
import type { StoredFile } from "../files/files.js";
import {
  type ChatState,
  type ChatType,
  getChatState,
  INTERRUPTED,
  listMessages,
  type MessageRow,
  type ToolDetails,
} from "./db.js";

// Keeps open chats in memory, and sends the page what happens in them.

export type ChatEntry =
  | { id: string; role: "user"; text: string; files: StoredFile[] }
  | { id: string; role: "assistant"; text: string }
  | ({ id: string; role: "tool" } & ToolDetails);

export interface Chat {
  id: string;
  type: ChatType;
  status: "idle" | "thinking" | "browsing";
  error: string | null;
  entries: ChatEntry[];
  /** The first message the AI still sees, or null if it sees them all. */
  windowStartId: string | null;
}

/** Sent to the page as things happen. A snapshot always comes first. */
export type ChatEvent =
  | { type: "snapshot"; chat: Chat }
  | { type: "status"; status: Chat["status"]; error: string | null }
  | { type: "window"; windowStartId: string | null }
  | { type: "entry"; entry: ChatEntry }
  | { type: "text"; id: string; text: string };

type Listener = (event: ChatEvent) => void;

/**
 * A chat someone has open or that is being answered. The database holds every
 * finished message; this adds what is happening right now.
 */
export interface LiveChat extends Chat, ChatState {
  listeners: Set<Listener>;
  /** Who sent the last message. */
  memberId: string | null;
  abort: AbortController;
  /** The browsers at work for this chat. */
  trips: Set<Trip>;
  /** Files already fetched for the AI, which sees the whole chat every time. */
  fileParts: Map<string, OpenAI.ChatCompletionContentPart>;
}

const liveChats = new Map<string, Promise<LiveChat | null>>();

async function load(id: string): Promise<LiveChat | null> {
  const state = await getChatState(id);
  if (!state) return null;
  const rows = await listMessages(id);
  return {
    ...state,
    id,
    status: "idle",
    error: null,
    entries: rows.flatMap(toEntry),
    windowStartId: findWindowStart(rows, state.windowStart),
    listeners: new Set(),
    memberId: null,
    abort: new AbortController(),
    trips: new Set(),
    fileParts: new Map(),
  };
}

export const findWindowStart = (rows: MessageRow[], windowStart: number | null) =>
  windowStart === null ? null : (rows.find((row) => row.position >= windowStart)?.id ?? null);

/** Everyone looking at a chat shares one copy, kept while it's in use. */
export async function openChat(id: string): Promise<LiveChat> {
  let loading = liveChats.get(id);
  if (!loading) {
    loading = load(id);
    liveChats.set(id, loading);
    loading.then(
      (chat) => chat || liveChats.delete(id),
      () => liveChats.delete(id),
    );
  }
  const chat = await loading;
  if (!chat) throw new Error("That chat doesn't exist");
  return chat;
}

export function closeIfUnused(chat: LiveChat): void {
  if (chat.status === "idle" && chat.listeners.size === 0) liveChats.delete(chat.id);
}

export function emit(chat: LiveChat, event: ChatEvent): void {
  for (const listener of chat.listeners) listener(event);
}

export function setStatus(chat: LiveChat, status: Chat["status"], error: string | null = null): void {
  chat.status = status;
  chat.error = error;
  emit(chat, { type: "status", status, error });
}

export function show(chat: LiveChat, entry: ChatEntry): void {
  if (!chat.entries.includes(entry)) chat.entries.push(entry);
  emit(chat, { type: "entry", entry });
}

/** Sends a chat and everything that happens in it, until the returned function is called. */
export async function watchChat(id: string, listener: Listener): Promise<() => void> {
  const chat = await openChat(id);
  const { type, status, error, entries, windowStartId } = chat;
  listener({ type: "snapshot", chat: { id, type, status, error, entries, windowStartId } });
  chat.listeners.add(listener);
  return () => {
    chat.listeners.delete(listener);
    closeIfUnused(chat);
  };
}

function toEntry(row: MessageRow): ChatEntry[] {
  const { id } = row;
  if (row.role === "user") {
    return [{ id, role: "user", text: row.content ?? "", files: row.files }];
  }
  if (row.role === "assistant") {
    return row.content?.trim() ? [{ id, role: "assistant", text: row.content }] : [];
  }
  if (!row.details) return [];
  if (row.details.tool !== "use_browser") return [{ id, role: "tool", ...row.details }];
  const { sentTask: _sentTask, runId: _runId, model: _model, ...details } = row.details;
  // Without a result, nothing is running it any more.
  const interrupted = row.content === null && { error: INTERRUPTED };
  return [{ id, role: "tool", ...details, ...interrupted }];
}
