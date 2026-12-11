import { randomUUID } from "node:crypto";
import type OpenAI from "openai";
import { stopTrip } from "../browsers/trip.js";
import type { StoredFile } from "../files/files.js";
import type { Member } from "../households/db.js";
import {
  askAi,
  createCallInfo,
  createOpenRouter,
  describeAiError,
  type ToolCall,
} from "../llm/openrouter.js";
import {
  addAssistantMessage,
  addUserMessage,
  type ChatType,
  listMessages,
  type MessageRow,
  saveChatWindow,
  saveToolMessage,
} from "./db.js";
import { buildHistory } from "./history.js";
import {
  closeIfUnused,
  emit,
  findWindowStart,
  type LiveChat,
  openChat,
  setStatus,
  show,
} from "./live.js";
import type { Tool } from "./tools.js";
import { type ReplyTracker, trackReply } from "./tracking.js";

// Runs the conversation: takes a message, asks the AI, and does what it asks for.

const MAX_TURNS = 12;
/** More than this wait for one to finish. Browser Use allows 10 for the whole account. */
const MAX_BROWSERS = 8;
const MAX_FILES = 10;

export async function startChat(
  type: ChatType,
  { householdId, memberId }: Member,
  text: string,
  fileIds: string[],
  instructions: string,
  tools: Tool[],
): Promise<string> {
  const message = checkMessage(text, fileIds);
  const { chatId } = await addUserMessage({ ...message, chat: { householdId, type } });
  const chat = await openChat(chatId);
  chat.memberId = memberId;
  void answer(chat, instructions, tools, trackReply(chatId, message.id, memberId));
  return chatId;
}

export async function sendMessage(
  chatId: string,
  memberId: string,
  text: string,
  fileIds: string[],
  instructions: string,
  tools: Tool[],
): Promise<void> {
  const message = checkMessage(text, fileIds);
  const chat = await openChat(chatId);
  if (chat.status !== "idle") throw new Error("Wait for the current reply first");
  setStatus(chat, "thinking");
  chat.memberId = memberId;
  try {
    const { files } = await addUserMessage({ ...message, chat: { id: chatId } });
    show(chat, { id: message.id, role: "user", text: message.text, files });
  } catch (error) {
    setStatus(chat, "idle");
    closeIfUnused(chat);
    throw error;
  }
  void answer(chat, instructions, tools, trackReply(chatId, message.id, memberId));
}

function checkMessage(text: string, fileIds: string[]) {
  const words = text.replaceAll("\0", "").trim();
  if (!words && fileIds.length === 0) throw new Error("Write a message or add a file");
  if (fileIds.length > MAX_FILES) throw new Error(`Send up to ${MAX_FILES} files at a time`);
  createOpenRouter(); // Fails here if the key is missing, before anything is saved.
  return { id: randomUUID(), text: words, fileIds };
}

export async function stopChat(chatId: string): Promise<void> {
  const chat = await openChat(chatId);
  if (chat.status === "idle") return;
  // If the browser can't be stopped, this throws and the chat keeps following it.
  const stopBrowsers = () => Promise.all([...chat.trips].map(stopTrip));
  await stopBrowsers();
  chat.abort.abort(); // No more browsers start after this.
  await stopBrowsers();
}

async function answer(
  chat: LiveChat,
  instructions: string,
  tools: Tool[],
  tracker: ReplyTracker,
): Promise<void> {
  chat.abort = new AbortController();
  setStatus(chat, "thinking");
  let problem: string | null = null;
  try {
    await converse(chat, instructions, tools, tracker);
  } catch (error) {
    if (!chat.abort.signal.aborted) {
      console.error("Chat reply failed:", error);
      problem = describeAiError(error);
    }
  }
  const stopped = chat.abort.signal.aborted;
  tracker.finish(problem ? "failed" : stopped ? "stopped" : "done", problem);
  setStatus(chat, "idle", problem);
  closeIfUnused(chat);
}

async function converse(
  chat: LiveChat,
  instructions: string,
  tools: Tool[],
  tracker: ReplyTracker,
): Promise<void> {
  const { signal } = chat.abort;
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    setStatus(chat, "thinking");
    const calls = await streamReply(chat, instructions, tools, tracker);
    const trips: (() => Promise<void>)[] = [];
    for (const call of calls) {
      const tool = tools.find(
        ({ definition }) => definition.name === call.function.name,
      );
      const input = parseInput(call.function.arguments);
      if (signal.aborted) {
        await saveToolMessage(chat.id, randomUUID(), call.id, "Not done: the person pressed Stop.", null);
      } else if (!tool || !input) {
        const reason = tool ? "the input must be a JSON object" : "there is no such tool";
        await saveToolMessage(chat.id, randomUUID(), call.id, `Error: ${reason}.`, null);
      } else {
        const run = () => tracker.timeTool(call.id, () => tool.run(chat, call.id, input));
        if (tool.parallel) trips.push(run);
        else await run();
      }
    }
    // As soon as one browser finishes, the next one starts.
    const work = async () => {
      for (let run = trips.shift(); run; run = trips.shift()) await run();
    };
    // Waits for every browser, even if one has a problem.
    const results = await Promise.allSettled(Array.from({ length: MAX_BROWSERS }, work));
    const failed = results.find((result) => result.status === "rejected");
    if (failed) throw failed.reason;
    if (calls.length === 0 || signal.aborted) return;
  }
  throw new Error("The AI kept going without finishing, so it was stopped.");
}

/** Shows a reply as it's written, saves it, and returns the tools it asked for. */
async function streamReply(
  chat: LiveChat,
  instructions: string,
  tools: Tool[],
  tracker: ReplyTracker,
): Promise<ToolCall[]> {
  const { signal } = chat.abort;
  const definitions = tools.map(({ definition }) => ({
    type: "function" as const,
    function: definition,
  }));
  const oldResults = new Map(
    tools.flatMap(({ definition, oldResult }) => (oldResult ? [[definition.name, oldResult]] : [])),
  );
  const rows = await listMessages(chat.id);
  const { windowStart, tokenScale, fileParts } = chat;
  const history = await buildHistory({
    rows,
    windowStart,
    tokenScale,
    fileParts,
    tools: definitions,
    oldResults,
    instructions,
  });
  if (history.windowStart !== windowStart) {
    chat.windowStart = history.windowStart;
    chat.windowStartId = findWindowStart(rows, chat.windowStart);
    await saveChatWindow(chat.id, chat);
    emit(chat, { type: "window", windowStartId: chat.windowStartId });
  }

  const entry = { id: randomUUID(), role: "assistant" as const, text: "" };
  const info = createCallInfo();
  const callId = tracker.startCall(info.model, {
    messages: withoutFileContents(history.messages, rows, fileParts),
    tools: definitions,
  });
  let finished = false;
  let problem: unknown = null;
  try {
    const calls = await askAi({
      messages: history.messages,
      tools: definitions,
      signal,
      info,
      onText: (text) => {
        entry.text += text;
        if (chat.entries.includes(entry)) emit(chat, { type: "text", id: entry.id, text });
        else if (entry.text.trim()) show(chat, entry);
      },
    });
    if (signal.aborted) return [];
    finished = true;
    await addAssistantMessage(chat.id, entry.id, entry.text, calls.length ? calls : null);
    if (info.promptTokens) {
      // Limited, so that one odd count can't empty the chat or let it grow without end.
      chat.tokenScale = Math.min(4, Math.max(0.5, info.promptTokens / history.estimatedTokens));
      await saveChatWindow(chat.id, chat);
    }
    return calls;
  } catch (error) {
    problem = error;
    throw error;
  } finally {
    // Keep what was already on the screen when a reply is cut short.
    if (!finished && entry.text.trim()) {
      await addAssistantMessage(chat.id, entry.id, entry.text, null);
    }
    tracker.finishCall(callId, info, entry.id, signal.aborted ? null : problem);
  }
}

/** What was sent to the AI, with each file's id and name in place of its contents. */
function withoutFileContents(
  messages: OpenAI.ChatCompletionMessageParam[],
  rows: MessageRow[],
  fileParts: LiveChat["fileParts"],
): object[] {
  const ids = new Map([...fileParts].map(([id, part]) => [part, id]));
  const files = new Map<string | undefined, StoredFile>(
    rows.flatMap((row) => row.files.map((file) => [file.id, file])),
  );
  const replace = (part: OpenAI.ChatCompletionContentPart) => {
    const id = ids.get(part);
    if (!id && part.type === "text") return part;
    return { type: "stored_file", id, name: files.get(id)?.name };
  };
  return messages.map((message) =>
    message.role === "user" && Array.isArray(message.content)
      ? { ...message, content: message.content.map(replace) }
      : message,
  );
}

function parseInput(json: string): Record<string, unknown> | null {
  try {
    const input: unknown = JSON.parse(json);
    return input && typeof input === "object" ? (input as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
