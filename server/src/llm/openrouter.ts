import { randomUUID } from "node:crypto";
import OpenAI from "openai";
import { firstLine } from "../server/errors.js";

// Any OpenRouter model that supports tools: https://openrouter.ai/models
// The chat also needs one that accepts images.
const DEFAULT_MODEL = "anthropic/claude-opus-5.5";

/** Settings OpenRouter accepts in addition to OpenAI's. */
interface OpenRouterOptions {
  reasoning?: { effort: "low" | "medium" | "high" };
  cache_control?: { type: "ephemeral" };
  plugins?: { id: "file-parser"; pdf: { engine: "cloudflare-ai" | "mistral-ocr" | "native" } }[];
}

const getModel = () => process.env.OPENROUTER_MODEL || DEFAULT_MODEL;

export function createOpenRouter(): OpenAI {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new Error(
      "No OpenRouter key found. Add OPENROUTER_API_KEY to server/.env, then restart the backend.",
    );
  }
  return new OpenAI({
    apiKey,
    baseURL: process.env.OPENROUTER_BASE_URL ?? "https://openrouter.ai/api/v1",
  });
}

export type ToolCall = OpenAI.ChatCompletionMessageFunctionToolCall;

/** What OpenRouter says about a request. Null is unknown. */
export interface CallInfo {
  /** OpenRouter's id for it. */
  generationId: string | null;
  model: string;
  finishReason: string | null;
  promptTokens: number | null;
  /** Part of `promptTokens`. */
  cachedTokens: number | null;
  cacheWriteTokens: number | null;
  completionTokens: number | null;
  /** Part of `completionTokens`. */
  reasoningTokens: number | null;
  costUsd: number | null;
}

export const createCallInfo = (): CallInfo => ({
  generationId: null,
  model: getModel(),
  finishReason: null,
  promptTokens: null,
  cachedTokens: null,
  cacheWriteTokens: null,
  completionTokens: null,
  reasoningTokens: null,
  costUsd: null,
});

/** OpenRouter's counts have more in them than OpenAI's. */
type Usage = OpenAI.CompletionUsage & {
  cost?: number;
  prompt_tokens_details?: { cache_write_tokens?: number };
};

function readUsage(info: CallInfo, usage: Usage): void {
  info.promptTokens = usage.prompt_tokens ?? null;
  info.cachedTokens = usage.prompt_tokens_details?.cached_tokens ?? null;
  info.cacheWriteTokens = usage.prompt_tokens_details?.cache_write_tokens ?? null;
  info.completionTokens = usage.completion_tokens ?? null;
  info.reasoningTokens = usage.completion_tokens_details?.reasoning_tokens ?? null;
  info.costUsd = usage.cost ?? null;
}

interface Question {
  messages: OpenAI.ChatCompletionMessageParam[];
  tools: OpenAI.ChatCompletionFunctionTool[];
  signal: AbortSignal;
  /** Gets each new piece of the reply as it's written. */
  onText: (text: string) => void;
  /** Filled in along the way, so that it's also there if the reply fails. */
  info: CallInfo;
}

/**
 * Asks the AI, and returns the tools it wants to use. Fails if the reply isn't
 * complete. Returns none if `signal` stopped it.
 */
export async function askAi({
  messages,
  tools,
  signal,
  onText,
  info,
}: Question): Promise<ToolCall[]> {
  const { model } = info;
  const request: OpenAI.ChatCompletionCreateParamsStreaming & OpenRouterOptions = {
    model,
    messages,
    tools,
    max_tokens: 16_000,
    stream: true,
    stream_options: { include_usage: true },
    // Free, unlike the engine OpenRouter picks for PDFs by default.
    plugins: [{ id: "file-parser", pdf: { engine: "cloudflare-ai" } }],
    // Claude models only reuse earlier messages at a lower price when asked to.
    ...(model.includes("anthropic/") && {
      cache_control: { type: "ephemeral" as const },
    }),
  };

  const parts: ToolCall[] = [];
  let refused = false;
  let hasText = false;
  const stream = await createOpenRouter().chat.completions.create(request, { signal });
  for await (const chunk of stream) {
    info.generationId = chunk.id || info.generationId;
    info.model = chunk.model || info.model;
    if (chunk.usage) readUsage(info, chunk.usage);
    // OpenRouter can report a provider's failure partway through a reply.
    const { error } = chunk as { error?: { message?: string } };
    if (error) throw new Error(`OpenRouter error: ${error.message ?? "unknown"}`);
    const choice = chunk.choices?.[0];
    if (!choice) continue;
    info.finishReason = choice.finish_reason ?? info.finishReason;
    if (choice.delta?.refusal) refused = true;
    for (const part of choice.delta?.tool_calls ?? []) {
      const call = (parts[part.index] ??= {
        id: "",
        type: "function",
        function: { name: "", arguments: "" },
      });
      call.id ||= part.id || "";
      call.function.name ||= part.function?.name ?? "";
      call.function.arguments += part.function?.arguments ?? "";
    }
    const text = choice.delta?.content?.replaceAll("\0", "");
    if (text) {
      if (text.trim()) hasText = true;
      onText(text);
    }
  }
  if (signal.aborted) return [];
  const { finishReason } = info;
  if (refused || finishReason === "content_filter") {
    throw new Error("The AI declined this request.");
  }
  if (finishReason === "length") throw new Error("The AI's reply was cut off.");
  if (finishReason === "error") throw new Error("The AI provider had an error. Try again.");
  if (!finishReason) throw new Error("The AI's reply stopped early. Try again.");
  const calls = parts.filter((call) => call?.function.name);
  for (const call of calls) call.id ||= randomUUID();
  if (!hasText && calls.length === 0) {
    throw new Error("The AI sent an empty reply. Try again.");
  }
  return calls;
}

export function describeAiError(error: unknown): string {
  if (error instanceof OpenAI.APIConnectionError) return "Could not reach OpenRouter.";
  if (!(error instanceof OpenAI.APIError)) return firstLine(error);
  if (error.status === 404 && /image/i.test(error.message)) {
    return `${getModel()} can't read photos. Set OPENROUTER_MODEL in server/.env to a model that can, then restart the backend.`;
  }
  switch (error.status) {
    case 401:
      return "OpenRouter rejected the key. Check OPENROUTER_API_KEY in server/.env.";
    case 402:
      return "Your OpenRouter account doesn't have enough credit.";
    case 429:
      return "OpenRouter's rate limit was reached. Try again in a minute.";
    default:
      return `OpenRouter error: ${firstLine(error)}`;
  }
}
