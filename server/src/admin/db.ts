import type OpenAI from "openai";
import type { MessageRow, ReplyStatus, ToolDetails } from "../chatEngine/db.js";
import { getDatabase } from "../db/connection.js";
import type { StoredFile } from "../files/files.js";
import type { CallInfo } from "../llm/openrouter.js";

/** Everything the AI did to answer one message. */
export interface ReplySummary {
  id: string;
  household: string | null;
  /** Who sent the message. */
  member: string | null;
  chatType: string;
  question: string;
  status: ReplyStatus;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  aiCalls: number;
  browsers: number;
  aiCostUsd: number;
  /** What Browser Use reported, for the browsers that finished. */
  browserCostUsd: number;
  /** Whether the real cost is higher, because part of it is unknown. */
  costIsPartial: boolean;
  /** AI calls, tools and browsers that failed, even if the reply didn't. */
  problems: number;
}

export interface ReplyTotals {
  replies: number;
  failed: number;
  aiCostUsd: number;
  browserCostUsd: number;
  costIsPartial: boolean;
  /** Half of the finished replies were faster than this. */
  typicalSeconds: number | null;
}

/** One request to the AI. */
export interface AiCall extends CallInfo {
  id: string;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  /** What the AI wrote. */
  text: string | null;
  toolCalls: MessageRow["toolCalls"];
}

/** Something the AI did between its calls. */
export interface ToolUse {
  id: string;
  name: string;
  /** As the AI wrote it, normally JSON. */
  input: string | null;
  /** What the AI was told. Null until it finishes. */
  result: string | null;
  details: ToolDetails | null;
  failed: boolean;
  startedAt: string;
  finishedAt: string | null;
}

export interface ReplyDetails {
  reply: ReplySummary;
  calls: AiCall[];
  tools: ToolUse[];
  files: StoredFile[];
  /** The database's clock, for how long the running steps have taken. */
  now: string;
}

const PAGE_SIZE = 100;

/** Whether a tool's message `t` says that it went wrong. */
const TOOL_FAILED = `(t.content LIKE 'Error%' OR t.details->>'error' IS NOT NULL
  OR t.details->'trip'->>'status' = 'failed')`;

/** The messages after question `q`, up to the next one in that chat. */
const IN_REPLY = (message: string) =>
  `${message}.chat_id = q.chat_id AND ${message}.position > q.position AND NOT EXISTS (
     SELECT FROM messages next WHERE next.chat_id = q.chat_id AND next.role = 'user'
       AND next.position > q.position AND next.position < ${message}.position)`;

const SUMMARIES = `
  SELECT r.id, c.household_id AS "householdId", h.name AS household, u.name AS member,
         c.type AS "chatType", q.content AS question, r.status, r.error,
         r.started_at AS "startedAt", r.finished_at AS "finishedAt",
         a.calls AS "aiCalls", b.browsers, a.cost AS "aiCostUsd", b.cost AS "browserCostUsd",
         a.unknown OR b.unknown AS "costIsPartial", a.problems + b.problems AS problems
  FROM ai_replies r
  JOIN messages q ON q.id = r.question_id
  JOIN chats c ON c.id = r.chat_id
  LEFT JOIN households h ON h.id = c.household_id
  LEFT JOIN household_members m ON m.id = r.member_id
  LEFT JOIN users u ON u.id = m.user_id
  CROSS JOIN LATERAL (
    SELECT count(*)::int AS calls, coalesce(sum(cost_usd), 0)::float8 AS cost,
           count(error)::int AS problems,
           -- Without an id, OpenRouter never started on it.
           coalesce(bool_or(cost_usd IS NULL AND (generation_id IS NOT NULL OR error IS NULL)
                            AND (finished_at IS NOT NULL OR r.status <> 'running')), false) AS unknown
    FROM ai_calls WHERE reply_id = r.id) a
  CROSS JOIN LATERAL (
    SELECT count(*) FILTER (WHERE t.details->>'tool' = 'use_browser')::int AS browsers,
           coalesce(sum((t.details->'trip'->>'costUsd')::float8), 0) AS cost,
           (count(*) FILTER (WHERE ${TOOL_FAILED}))::int AS problems,
           coalesce(bool_or(t.details->>'tool' = 'use_browser'
                            AND t.details->'trip'->>'costUsd' IS NULL
                            AND (t.details->>'runId' IS NOT NULL OR t.content IS NULL)
                            AND r.status <> 'running'), false) AS unknown
    FROM messages t WHERE t.role = 'tool' AND ${IN_REPLY("t")}) b`;

export async function listReplies(filter: {
  days: number;
  householdId: string | null;
  onlyProblems: boolean;
  /** Only replies that started earlier, for the next page. The totals ignore it. */
  before: string | null;
}): Promise<{ totals: ReplyTotals; replies: ReplySummary[]; hasMore: boolean }> {
  const matching = `WITH summaries AS (${SUMMARIES}
      WHERE r.started_at > now() - $1 * interval '1 day'
        AND ($2::uuid IS NULL OR c.household_id = $2)),
    matching AS (
      SELECT * FROM summaries WHERE NOT $3::boolean OR status = 'failed' OR problems > 0)`;
  const values = [filter.days, filter.householdId, filter.onlyProblems];
  const [totals, replies] = await Promise.all([
    getDatabase().query<ReplyTotals>(
      `${matching}
       SELECT count(*)::int AS replies,
              (count(*) FILTER (WHERE status = 'failed'))::int AS failed,
              coalesce(sum("aiCostUsd"), 0) AS "aiCostUsd",
              coalesce(sum("browserCostUsd"), 0) AS "browserCostUsd",
              coalesce(bool_or("costIsPartial"), false) AS "costIsPartial",
              (percentile_cont(0.5) WITHIN GROUP (
                ORDER BY extract(epoch FROM "finishedAt" - "startedAt"))
                FILTER (WHERE status = 'done'))::float8 AS "typicalSeconds"
       FROM matching`,
      values,
    ),
    getDatabase().query<ReplySummary>(
      `${matching}
       SELECT * FROM matching WHERE $4::timestamptz IS NULL OR "startedAt" < $4
       ORDER BY "startedAt" DESC LIMIT ${PAGE_SIZE + 1}`,
      [...values, filter.before],
    ),
  ]);
  return {
    totals: totals.rows[0]!,
    replies: replies.rows.slice(0, PAGE_SIZE),
    hasMore: replies.rows.length > PAGE_SIZE,
  };
}

export async function getReply(id: string): Promise<ReplyDetails> {
  const [summaries, calls, messages] = await Promise.all([
    getDatabase().query<ReplySummary & { now: string }>(
      `SELECT *, now() AS now FROM (${SUMMARIES} WHERE r.id = $1) summary`,
      [id],
    ),
    getDatabase().query<AiCall>(
      `SELECT a.id, a.generation_id AS "generationId", a.model, a.finish_reason AS "finishReason",
              a.error, a.prompt_tokens AS "promptTokens", a.cached_tokens AS "cachedTokens",
              a.cache_write_tokens AS "cacheWriteTokens",
              a.completion_tokens AS "completionTokens",
              a.reasoning_tokens AS "reasoningTokens", a.cost_usd::float8 AS "costUsd",
              a.started_at AS "startedAt", a.finished_at AS "finishedAt",
              m.content AS text, m.tool_calls AS "toolCalls"
       FROM ai_calls a LEFT JOIN messages m ON m.id = a.message_id
       WHERE a.reply_id = $1 ORDER BY a.started_at`,
      [id],
    ),
    getDatabase().query<
      Pick<MessageRow, "id" | "toolCalls" | "toolCallId" | "details" | "content"> &
        Pick<ToolUse, "failed" | "startedAt" | "finishedAt">
    >(
      `SELECT t.id, t.tool_calls AS "toolCalls", t.tool_call_id AS "toolCallId", t.content,
              t.details, t.created_at AS "startedAt",
              -- Ones that were never run only have a result.
              coalesce(t.finished_at, CASE WHEN t.content IS NOT NULL THEN t.created_at END)
                AS "finishedAt",
              coalesce(t.role = 'tool' AND ${TOOL_FAILED}, false) AS failed
       FROM ai_replies r JOIN messages q ON q.id = r.question_id
       JOIN messages t ON ${IN_REPLY("t")}
       WHERE r.id = $1 ORDER BY t.position`,
      [id],
    ),
  ]);
  const summary = summaries.rows[0];
  if (!summary) throw new Error("That reply doesn't exist");
  const { now, ...reply } = summary;
  const { rows: files } = await getDatabase().query<StoredFile>(
    `SELECT f.id, f.name, f.type, f.size FROM files f
     JOIN ai_replies r ON r.question_id = f.message_id WHERE r.id = $1 ORDER BY f.created_at`,
    [id],
  );

  const asked = new Map(
    messages.rows.flatMap((row) => (row.toolCalls ?? []).map((call) => [call.id, call.function])),
  );
  const tools = messages.rows.flatMap(
    ({ id, toolCallId, content, details, failed, startedAt, finishedAt }): ToolUse[] => {
      if (!toolCallId) return [];
      const call = asked.get(toolCallId);
      const name = call?.name ?? "unknown";
      const input = call?.arguments ?? null;
      return [{ id, name, input, result: content, details, failed, startedAt, finishedAt }];
    },
  );
  return { reply, calls: calls.rows, tools, files, now };
}

/** What the AI was sent, or null if that was cleared. Has ids in place of files. */
export async function getCallRequest(
  id: string,
): Promise<{ messages: object[]; tools: OpenAI.ChatCompletionFunctionTool[] } | null> {
  const { rows } = await getDatabase().query<{ request: Awaited<ReturnType<typeof getCallRequest>> }>(
    "SELECT request FROM ai_calls WHERE id = $1",
    [id],
  );
  if (!rows[0]) throw new Error("That AI call doesn't exist");
  return rows[0].request;
}

export async function listHouseholds(): Promise<{ id: string; name: string }[]> {
  const { rows } = await getDatabase().query<{ id: string; name: string }>(
    "SELECT id, name FROM households ORDER BY name, created_at",
  );
  return rows;
}
