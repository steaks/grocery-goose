import { useQuery } from "@tanstack/react-query";
import { Link, useCanGoBack, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { formatCost, formatSeconds, secondsBetween, STATUS_NAMES } from "./adminFormat";
import { AdminCall, AdminTool } from "./AdminStep";
import { type AiCall, replyQuery, type ReplyDetails, type ToolUse } from "./api";
import "./admin.css";

/** One bar of the timeline. */
type Step = {
  id: string;
  name: string;
  failed: boolean;
  startedAt: string;
  finishedAt: string | null;
  /** Null if it's unknown, and undefined if it's free. */
  costUsd?: number | null;
} & ({ call: AiCall; isFirst: boolean } | { tool: ToolUse });

/** What the AI did to answer one message, and how long each part took. */
export function AdminReply({ id }: { id: string }) {
  const { data, error } = useQuery(replyQuery(id));
  const [chosenId, setChosenId] = useState<string | null>(null);
  if (!data) {
    return (
      <main className="admin">
        <BackToReplies />
        {error ? <p role="alert">{error.message}</p> : <p role="status">Loading…</p>}
      </main>
    );
  }

  const { reply, files, now } = data;
  const steps = toSteps(data);
  const end = reply.finishedAt ?? now;
  // Starts with what went wrong, if anything did.
  const chosen =
    steps.find((step) => step.id === chosenId) ?? steps.find(({ failed }) => failed) ?? steps[0];

  return (
    <main className="admin">
      <BackToReplies />
      <header>
        <h1>{reply.question || "(Only files)"}</h1>
        <p>
          {[
            reply.member,
            reply.household ?? "Deleted household",
            reply.chatType === "household" ? "Choosing stores" : "Grocery list",
            new Date(reply.startedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }),
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {files.length > 0 && <p>Files: {files.map(({ name }) => name).join(", ")}</p>}
      </header>
      {error && <p role="alert">{error.message}</p>}
      {reply.error && <p role="alert">{reply.error}</p>}

      <dl className="admin-totals">
        <div>
          <dt>Result</dt>
          <dd>
            <span className={`dot ${reply.status}`} />
            {STATUS_NAMES[reply.status]}
          </dd>
        </div>
        <div>
          <dt>Time</dt>
          <dd>{formatSeconds(secondsBetween(reply.startedAt, end))}</dd>
        </div>
        <div>
          <dt>Cost</dt>
          <dd>
            {formatCost(reply.aiCostUsd + reply.browserCostUsd, reply.costIsPartial)}
            <small>
              AI {formatCost(reply.aiCostUsd)}, browsers {formatCost(reply.browserCostUsd)}
              {reply.costIsPartial && ". + means some costs are unknown"}
            </small>
          </dd>
        </div>
      </dl>

      {steps.length > 0 && (
        <ol className="timeline" aria-label="Steps">
          {steps.map((step) => (
            <TimelineRow
              key={step.id}
              step={step}
              reply={{ start: reply.startedAt, end, isRunning: reply.status === "running" }}
              isChosen={step === chosen}
              onChoose={() => setChosenId(step.id)}
            />
          ))}
        </ol>
      )}
      {chosen && (
        <section className="admin-step" aria-label={chosen.name}>
          <h2>{chosen.name}</h2>
          {"call" in chosen ? (
            <AdminCall key={chosen.id} call={chosen.call} isFirst={chosen.isFirst} />
          ) : (
            <AdminTool key={chosen.id} tool={chosen.tool} />
          )}
        </section>
      )}
    </main>
  );
}

function toSteps({ calls, tools }: ReplyDetails): Step[] {
  const steps: Step[] = [
    ...calls.map((call, index) => ({
      ...pickTimes(call),
      name: `AI call ${index + 1}`,
      failed: call.error !== null,
      costUsd: call.costUsd,
      call,
      isFirst: index === 0,
    })),
    ...tools.map((tool) => {
      const trip = tool.details?.tool === "use_browser" ? tool.details : null;
      return {
        ...pickTimes(tool),
        name: trip ? `Browser: ${trip.label || "no name"}` : tool.name,
        failed: tool.failed,
        ...(trip && { costUsd: trip.trip?.costUsd ? Number(trip.trip.costUsd) : null }),
        tool,
      };
    }),
  ];
  return steps.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
}

const pickTimes = ({ id, startedAt, finishedAt }: AiCall | ToolUse) => ({
  id,
  startedAt,
  finishedAt,
});

function TimelineRow({
  step,
  reply,
  isChosen,
  onChoose,
}: {
  step: Step;
  reply: { start: string; end: string; isRunning: boolean };
  isChosen: boolean;
  onChoose: () => void;
}) {
  const total = Math.max(0.001, secondsBetween(reply.start, reply.end));
  const seconds = secondsBetween(step.startedAt, step.finishedAt ?? reply.end);
  const percent = (value: number) => Math.min(100, Math.max(0, (value / total) * 100));
  const left = percent(secondsBetween(reply.start, step.startedAt));
  const isRunning = !step.finishedAt && reply.isRunning;
  const kind = "call" in step ? "ai" : step.tool.details?.tool === "use_browser" ? "browser" : "tool";
  return (
    <li>
      <button type="button" aria-pressed={isChosen} className={kind} onClick={onChoose}>
        <span className="timeline-name">
          {step.name}
          {step.failed && <span className="bad"> failed</span>}
        </span>
        <span className="timeline-track" aria-hidden="true">
          <span
            className={`timeline-bar ${step.failed ? "failed" : isRunning ? "running" : ""}`}
            style={{ left: `${left}%`, width: `${Math.min(percent(seconds), 100 - left)}%` }}
          />
        </span>
        <span className="number">
          {step.finishedAt || isRunning ? formatSeconds(seconds) : "Cut short"}
        </span>
        <span className="number">
          {step.costUsd === undefined || isRunning
            ? ""
            : step.costUsd === null
              ? "Unknown"
              : formatCost(step.costUsd)}
        </span>
      </button>
    </li>
  );
}

/** Goes back to the list as it was, with its filters. */
function BackToReplies() {
  const router = useRouter();
  const canGoBack = useCanGoBack();
  return (
    <Link
      to="/observability"
      className="button"
      onClick={(event) => {
        // Opening it in another tab still works as usual.
        if (!canGoBack || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        router.history.back();
      }}
    >
      All replies
    </Link>
  );
}
