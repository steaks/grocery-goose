import type OpenAI from "openai";
import { isImage, MAX_TEXT_CHARS, type StoredFile, toModelContent } from "../files/files.js";
import { INTERRUPTED, type MessageRow } from "./db.js";

// Decides how much of a chat the AI sees. The page always shows all of it.

/** When a chat reaches this many tokens, its oldest questions are left out. */
const getTokenLimit = () => Number(process.env.CHAT_TOKEN_LIMIT) || 50_000;
/**
 * How far to cut, as a share of the limit. Repeated text costs less only while
 * the start of the chat stays the same, so this cuts a lot, but rarely.
 */
const CUT_TO = 0.6;
/** Files older than this many questions are replaced by a note. */
const QUESTIONS_WITH_FILES = 3;

const CHARS_PER_TOKEN = 4;
const IMAGE_TOKENS = 1_500;
const MAX_LISTED_FILES = 50;

export const OPEN_FILE = "open_file" as const;

/** A question, and everything the AI said and did to answer it. */
type Turn = MessageRow[];

interface HistoryOptions {
  rows: MessageRow[];
  /** The position of the first message to include, or null for all. */
  windowStart: number | null;
  /** Corrects the estimates. See `token_scale` in database/grocerygoose.sql. */
  tokenScale: number;
  instructions: string;
  tools: OpenAI.ChatCompletionFunctionTool[];
  /** What replaces the earlier results of some tools, by the tool's name. See `oldResult` in tools.ts. */
  oldResults: Map<string, string>;
  /** Files already fetched, kept between replies. */
  fileParts: Map<string, OpenAI.ChatCompletionContentPart>;
}

export interface History {
  messages: OpenAI.ChatCompletionMessageParam[];
  windowStart: number | null;
  /** The uncorrected estimate, to compare with the real count. */
  estimatedTokens: number;
}

export async function buildHistory(options: HistoryOptions): Promise<History> {
  const { rows, tokenScale, fileParts } = options;
  const files = new Map(rows.flatMap((row) => row.files.map((file) => [file.id, file])));
  const allTurns = toTurns(rows).map((turn, index, { length }) =>
    index === length - 1 ? turn : withoutOldResults(turn, options.oldResults),
  );

  // Each turn's size depends on its age, because old files are left out.
  const sizes = allTurns.map((turn, index) =>
    estimateTurn(turn, hasFiles(index, allTurns.length), files),
  );
  const fixed = estimateText(options.instructions) + estimateText(JSON.stringify(options.tools));
  const sizeFrom = (first: number) =>
    fixed + sizes.slice(first).reduce((total, size) => total + size, 0);

  const { windowStart } = options;
  let first =
    windowStart === null
      ? 0
      : Math.max(0, allTurns.findIndex((turn) => turn[0]!.position >= windowStart));
  const limit = getTokenLimit();
  if (sizeFrom(first) * tokenScale > limit) {
    // Whole questions only: a tool call without its result would be rejected.
    while (first < allTurns.length - 1 && sizeFrom(first) * tokenScale > limit * CUT_TO) first++;
  }

  const messages: OpenAI.ChatCompletionMessageParam[] = [
    {
      role: "system",
      content: options.instructions + describeOmitted(allTurns.slice(0, first)),
    },
  ];
  const readFile = async (file: StoredFile) => {
    const part = fileParts.get(file.id) ?? (await toModelContent(file));
    fileParts.set(file.id, part);
    return part;
  };
  for (const [index, turn] of allTurns.entries()) {
    if (index < first) continue;
    messages.push(...(await toMessages(turn, hasFiles(index, allTurns.length), files, readFile)));
  }
  return {
    messages,
    windowStart: first === 0 ? null : allTurns[first]![0]!.position,
    estimatedTokens: sizeFrom(first),
  };
}

const hasFiles = (index: number, turnCount: number) => index >= turnCount - QUESTIONS_WITH_FILES;

function withoutOldResults(turn: Turn, oldResults: Map<string, string>): Turn {
  let calls: MessageRow["toolCalls"] = null;
  return turn.map((row) => {
    if (row.role === "assistant") calls = row.toolCalls;
    const call = row.role === "tool" && calls?.find(({ id }) => id === row.toolCallId);
    const replacement = call && oldResults.get(call.function.name);
    // Only errors have no details, and those can stay.
    return replacement && row.details ? { ...row, content: replacement } : row;
  });
}

function toTurns(rows: MessageRow[]): Turn[] {
  const turns: Turn[] = [];
  for (const row of rows) {
    if (row.role === "user" || turns.length === 0) turns.push([]);
    turns.at(-1)!.push(row);
  }
  return turns;
}

async function toMessages(
  turn: Turn,
  withFiles: boolean,
  files: Map<string, StoredFile>,
  readFile: (file: StoredFile) => Promise<OpenAI.ChatCompletionContentPart>,
): Promise<OpenAI.ChatCompletionMessageParam[]> {
  const messages: OpenAI.ChatCompletionMessageParam[] = [];
  for (const [index, row] of turn.entries()) {
    if (row.role === "user") {
      const words = row.content ? [{ type: "text" as const, text: row.content }] : [];
      const attached = withFiles
        ? await Promise.all(row.files.map(readFile))
        : row.files.map((file) => ({ type: "text" as const, text: describeFile(file) }));
      messages.push({ role: "user", content: [...words, ...attached] });
    } else if (row.role === "assistant") {
      const calls = row.toolCalls ?? [];
      messages.push({
        role: "assistant",
        content: row.content,
        ...(calls.length > 0 && { tool_calls: calls }),
      });

      // Every call needs an answer, even if a restart meant it never got one.
      const answers = new Map<string | null, MessageRow>();
      for (let next = index + 1; turn[next]?.role === "tool"; next++) {
        answers.set(turn[next]!.toolCallId, turn[next]!);
      }
      const opened: StoredFile[] = [];
      for (const call of calls) {
        const answer = answers.get(call.id);
        const file = openedFile(answer, files);
        if (file && withFiles) opened.push(file);
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content:
            file && !withFiles
              ? `You saw this file earlier. ${describeFile(file)}`
              : (answer?.content ?? `Not done: ${INTERRUPTED}`),
        });
      }
      // Tool results can only be text, so opened files follow in a message.
      if (opened.length > 0) {
        const parts = await Promise.all(opened.map(readFile));
        const label = { type: "text" as const, text: "(The files you opened with open_file:)" };
        messages.push({ role: "user", content: [label, ...parts] });
      }
    }
  }
  return messages;
}

function openedFile(
  row: MessageRow | undefined,
  files: Map<string, StoredFile>,
): StoredFile | undefined {
  return row?.details?.tool === OPEN_FILE ? files.get(row.details.fileId) : undefined;
}

const describeFile = ({ id, name, type }: StoredFile) =>
  `[Attached file ${JSON.stringify(name)} (${type}), id ${id}. Not shown any more. Use ${OPEN_FILE} to see it again.]`;

function describeOmitted(turns: Turn[]): string {
  if (turns.length === 0) return "";
  const files = turns.flatMap((turn) => turn.flatMap((row) => row.files)).slice(-MAX_LISTED_FILES);
  const list = files.map((file) => `\n- ${describeFile(file)}`).join("");
  return `\n\nThe beginning of this chat was left out because it got long. If the person refers to something you can't see, say so and ask, instead of guessing.${
    list && ` Files from that part:${list}`
  }`;
}

const estimateText = (text: string | null) => Math.ceil((text?.length ?? 0) / CHARS_PER_TOKEN);

function estimateFile({ type, size }: StoredFile): number {
  if (isImage(type)) return IMAGE_TOKENS;
  // A PDF's size says little about how much text is in it, so this is a rough guess.
  if (type === "application/pdf") return Math.min(50_000, Math.max(1_000, size / 50));
  return Math.min(size, MAX_TEXT_CHARS) / CHARS_PER_TOKEN;
}

function estimateTurn(turn: Turn, withFiles: boolean, files: Map<string, StoredFile>): number {
  let tokens = 0;
  for (const row of turn) {
    tokens += 5 + estimateText(row.content);
    if (row.toolCalls) tokens += estimateText(JSON.stringify(row.toolCalls));
    const opened = openedFile(row, files);
    for (const file of opened ? [opened] : row.files) {
      tokens += withFiles ? estimateFile(file) : estimateText(describeFile(file));
    }
  }
  return Math.ceil(tokens);
}
