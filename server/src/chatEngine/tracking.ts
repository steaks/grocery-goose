import { randomUUID } from "node:crypto";
import type { CallInfo } from "../llm/openrouter.js";
import { describeError } from "../server/errors.js";
import {
  addCall,
  addReply,
  clearOldRequests,
  finishCall,
  finishReply,
  finishTool,
  type ReplyStatus,
} from "./db.js";

// Records the AI's work for the admin page. A chat never waits for this, and
// carries on if it fails.

/** What was sent to the AI takes a lot of room, so it's only kept for a while. */
const DAYS_WITH_REQUESTS = 30;

export interface ReplyTracker {
  /** Returns an id for `finishCall`. */
  startCall: (model: string, request: object) => string;
  /** `messageId` is what the AI wrote, if that was saved. */
  finishCall: (id: string, info: CallInfo, messageId: string, error: unknown) => void;
  /** Runs a tool, and records how long it took. */
  timeTool: (toolCallId: string, run: () => Promise<void>) => Promise<void>;
  finish: (status: Exclude<ReplyStatus, "running">, error: string | null) => void;
}

/** Starts recording the reply to a message. */
export function trackReply(chatId: string, questionId: string, memberId: string): ReplyTracker {
  const replyId = randomUUID();
  // One at a time, because the later ones change what the earlier ones added.
  let last = Promise.resolve();
  const record = (save: () => Promise<void>) => {
    last = last.then(save).catch((error) => console.error("Couldn't record the AI's work:", error));
  };
  record(() => addReply({ id: replyId, chatId, questionId, memberId }));
  return {
    startCall: (model, request) => {
      const id = randomUUID();
      record(() => addCall({ id, replyId, model, request }));
      return id;
    },
    finishCall: (id, info, messageId, error) =>
      record(() => finishCall(id, info, messageId, error ? describeFully(error) : null)),
    timeTool: async (toolCallId, run) => {
      const start = performance.now();
      try {
        await run();
      } finally {
        const ms = performance.now() - start;
        record(() => finishTool(chatId, toolCallId, ms));
      }
    },
    finish: (status, error) => record(() => finishReply(replyId, status, error)),
  };
}

/**
 * Clears out old records. A reply that a server didn't get to finish stays
 * "running", because another server could still be working on it.
 */
export function onStart(): void {
  clearOldRequests(DAYS_WITH_REQUESTS).catch((error) =>
    console.error(`Couldn't tidy up the AI's records: ${describeError(error)}`),
  );
}

/** The original error, which says more than what the chat shows. */
const describeFully = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).slice(0, 2_000);
