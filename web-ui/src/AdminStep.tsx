import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import {
  type AiCall,
  type SentMessage,
  type SentRequest,
  sentRequestQuery,
  type ToolUse,
} from "./api";

const VIEWS = { sent: "Sent", reply: "Reply", raw: "Raw" };

/** What the AI was sent in one call, and what it answered. */
export function AdminCall({ call, isFirst }: { call: AiCall; isFirst: boolean }) {
  const [view, setView] = useState<keyof typeof VIEWS>("sent");
  return (
    <>
      {call.error && <p role="alert">{call.error}</p>}
      <Facts
        facts={{
          Model: call.model,
          "Tokens in": describeTokens(call.promptTokens, [
            [call.cachedTokens, "from the cache"],
            [call.cacheWriteTokens, "saved to the cache"],
          ]),
          "Tokens out": describeTokens(call.completionTokens, [
            [call.reasoningTokens, "for reasoning"],
          ]),
          "Ended with": call.finishReason,
          "OpenRouter ID": call.generationId,
        }}
      />
      <div className="tabs">
        {(Object.keys(VIEWS) as (keyof typeof VIEWS)[]).map((key) => (
          <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>
            {VIEWS[key]}
          </button>
        ))}
      </div>
      {view === "reply" ? <CallReply call={call} /> : <Sent {...{ call, isFirst, view }} />}
    </>
  );
}

function CallReply({ call }: { call: AiCall }) {
  if (!call.text?.trim() && !call.toolCalls?.length) {
    return <p>{call.finishedAt ? "The AI didn't write anything." : "Nothing yet."}</p>;
  }
  return <MessageText message={{ role: "assistant", content: call.text, tool_calls: call.toolCalls }} />;
}

function Sent({ call, isFirst, view }: { call: AiCall; isFirst: boolean; view: "sent" | "raw" }) {
  const { data, error } = useQuery(sentRequestQuery(call.id));
  if (error) return <p role="alert">{error.message}</p>;
  if (!data) return <p role="status">Loading…</p>;
  if (!data.request) return <p>This is only kept for 30 days, so it's gone.</p>;
  if (view === "raw") return <pre>{JSON.stringify(data.request, null, 2)}</pre>;

  const { instructions, earlier, recent } = splitMessages(data.request, isFirst);
  const { tools } = data.request;
  return (
    <>
      <Part title="Instructions">
        <Messages messages={instructions} />
      </Part>
      <Part title={`Available tools (${tools.length})`}>
        <ul>
          {tools.map(({ function: { name, description } }) => (
            <li key={name}>
              <strong>{name}</strong>: {description}
            </li>
          ))}
        </ul>
      </Part>
      {earlier.length > 0 && (
        <Part title={`Earlier messages (${earlier.length})`}>
          <Messages messages={earlier} />
        </Part>
      )}
      <Part title="Message(s)" open>
        <Messages messages={recent} />
      </Part>
    </>
  );
}

/**
 * Each call has the whole chat in it. What's new is the person's message, or in
 * later calls the AI's last answer and the results of the tools it asked for.
 */
function splitMessages({ messages }: SentRequest, isFirst: boolean) {
  const start = messages.findLastIndex(({ role }) => role === (isFirst ? "user" : "assistant"));
  const split = Math.max(1, start);
  return {
    instructions: messages.slice(0, 1),
    earlier: messages.slice(1, split),
    recent: messages.slice(split),
  };
}

/** What a tool was asked to do, and what it told the AI. */
export function AdminTool({ tool }: { tool: ToolUse }) {
  const trip = tool.details?.tool === "use_browser" ? tool.details : null;
  const problem = trip?.error ?? trip?.trip?.error;
  const steps = trip?.trip?.steps ?? [];
  return (
    <>
      {problem && <p role="alert">{problem}</p>}
      {trip && (
        <Facts
          facts={{
            Result: trip.trip?.status === "running" ? null : trip.trip?.status,
            Model: trip.model,
            "Browser Use run": trip.runId,
          }}
        />
      )}
      <Part title={trip ? "Browser request" : "Tool request"} open>
        {/* For a browser, the whole text it got. That's only saved once it finishes. */}
        <pre>{trip ? (trip.sentTask ?? trip.task) : formatJson(tool.input ?? "")}</pre>
        {trip && !trip.sentTask && <p>Our rules are added to this. They show here once it finishes.</p>}
      </Part>
      {steps.length > 0 && (
        <Part title={`Browser steps (${steps.length})`} open>
          <ol className="steps">
            {steps.map((step, index) => (
              <li key={index} className={step.kind}>
                <time dateTime={step.time}>{new Date(step.time).toLocaleTimeString()}</time>
                {step.text}
                {step.url && ` ${step.url}`}
              </li>
            ))}
          </ol>
        </Part>
      )}
      <Part title={trip ? "Browser response" : "Tool response"} open>
        {tool.result === null ? <p>Nothing yet.</p> : <pre>{formatJson(tool.result)}</pre>}
      </Part>
    </>
  );
}

function Facts({ facts }: { facts: Record<string, string | null | undefined> }) {
  return (
    <dl className="admin-facts">
      {Object.entries(facts).map(
        ([name, value]) =>
          value && (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ),
      )}
    </dl>
  );
}

function Part({ title, open, children }: { title: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open}>
      <summary>{title}</summary>
      {children}
    </details>
  );
}

const ROLES: Record<SentMessage["role"], string> = {
  system: "Instructions",
  user: "Person",
  assistant: "AI",
  tool: "Tool result",
};

function Messages({ messages }: { messages: SentMessage[] }) {
  return messages.map((message, index) => (
    <div key={index} className="admin-sent">
      {message.role !== "system" && <strong>{ROLES[message.role]}</strong>}
      <MessageText message={message} />
    </div>
  ));
}

/** Shown exactly as it was, instead of as Markdown. */
function MessageText({ message: { content, tool_calls: calls } }: { message: SentMessage }) {
  const parts = typeof content === "string" ? [{ type: "text" as const, text: content }] : content;
  return (
    <>
      {parts?.map((part, index) =>
        part.type === "stored_file" ? (
          <p key={index}>File: {part.name ?? part.id ?? "unknown"}</p>
        ) : (
          part.text && <pre key={index}>{formatJson(part.text)}</pre>
        ),
      )}
      {calls?.map((call) => (
        <div key={call.id}>
          <p>
            Uses <strong>{call.function.name}</strong>
          </p>
          <pre>{formatJson(call.function.arguments)}</pre>
        </div>
      ))}
    </>
  );
}

/** Spreads JSON over several lines. Leaves other text as it is. */
function formatJson(text: string): string {
  if (!/^\s*[{[]/.test(text)) return text;
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/** Such as "18,200 (15,900 from the cache)". */
function describeTokens(total: number | null, parts: [number | null, string][]): string {
  if (total === null) return "Unknown";
  const known = parts.flatMap(([count, what]) => (count ? `${count.toLocaleString()} ${what}` : []));
  return total.toLocaleString() + (known.length > 0 ? ` (${known.join(", ")})` : "");
}
