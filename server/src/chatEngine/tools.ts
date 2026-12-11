import type OpenAI from "openai";
import type { LiveChat } from "./live.js";

/**
 * Something the AI can do. Each tool saves its own result with saveToolMessage.
 * The ones that every chat has are in tools/.
 */
export interface Tool {
  definition: OpenAI.FunctionDefinition;
  run: (chat: LiveChat, callId: string, input: Record<string, unknown>) => Promise<void>;
  /** Whether several can run at the same time. */
  parallel?: boolean;
  /** Replaces its results for earlier messages, so the AI can't rely on something out of date. */
  oldResult?: string;
}
