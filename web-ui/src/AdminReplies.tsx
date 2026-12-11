import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { formatCost, formatSeconds, secondsBetween, STATUS_NAMES } from "./adminFormat";
import {
  householdsQuery,
  type RepliesResponse,
  repliesQuery,
  type ReplyFilter,
  type ReplySummary,
} from "./api";
import "./admin.css";

const DEFAULT_DAYS = 7;
const PERIODS = [
  [1, "Last 24 hours"],
  [7, "Last 7 days"],
  [30, "Last 30 days"],
  [365, "Last year"],
] as const;

/** Every reply the AI gave, newest first. */
export function AdminReplies({ filter }: { filter: ReplyFilter }) {
  const navigate = useNavigate();
  const { data, error } = useQuery({
    ...repliesQuery(filter),
    placeholderData: keepPreviousData,
  });
  const households = useQuery(householdsQuery).data?.households ?? [];
  // Other filters start again from the newest.
  const change = (changes: ReplyFilter) =>
    void navigate({ to: "/observability", search: { ...filter, before: undefined, ...changes } });

  return (
    <main className="admin">
      <header>
        <h1>Observability</h1>
        <div className="admin-filters">
          <select
            aria-label="Period"
            value={filter.days ?? DEFAULT_DAYS}
            onChange={({ target }) => change({ days: Number(target.value) })}
          >
            {PERIODS.map(([days, name]) => (
              <option key={days} value={days}>{name}</option>
            ))}
          </select>
          <select
            aria-label="Household"
            value={filter.householdId ?? ""}
            onChange={({ target }) => change({ householdId: target.value || undefined })}
          >
            <option value="">All households</option>
            {households.map(({ id, name }) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </select>
          <label>
            <input
              type="checkbox"
              checked={filter.problems ?? false}
              onChange={({ target }) => change({ problems: target.checked || undefined })}
            />
            Only problems
          </label>
        </div>
      </header>

      {error && <p role="alert">{error.message}</p>}
      {!data && !error && <p role="status">Loading…</p>}
      {data && (
        <>
          <Totals totals={data.totals} />
          {data.replies.length === 0 ? (
            <p>Nothing here. Replies are recorded from when this page was added.</p>
          ) : (
            <div className="admin-table">
              <table>
                <thead>
                  <tr>
                    <th>Started</th>
                    <th>Household</th>
                    <th>Message</th>
                    <th>Steps</th>
                    <th className="number">Time</th>
                    <th className="number">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {data.replies.map((reply) => (
                    <ReplyRow key={reply.id} reply={reply} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <nav aria-label="Pages" className="admin-pages">
            {filter.before && (
              <Link to="/observability" search={{ ...filter, before: undefined }} className="button">
                Newest
              </Link>
            )}
            {data.hasMore && (
              <Link
                to="/observability"
                search={{ ...filter, before: data.replies.at(-1)!.startedAt }}
                className="button"
              >
                Older
              </Link>
            )}
          </nav>
        </>
      )}
    </main>
  );
}

function Totals({ totals }: { totals: RepliesResponse["totals"] }) {
  const { replies, failed, aiCostUsd, browserCostUsd, costIsPartial, typicalSeconds } = totals;
  return (
    <dl className="admin-totals">
      <div>
        <dt>Replies</dt>
        <dd>{replies}</dd>
      </div>
      <div>
        <dt>Failed</dt>
        <dd className={failed > 0 ? "bad" : ""}>{failed}</dd>
      </div>
      <div>
        <dt>Cost</dt>
        <dd>
          {formatCost(aiCostUsd + browserCostUsd, costIsPartial)}
          <small>
            AI {formatCost(aiCostUsd)}, browsers {formatCost(browserCostUsd)}
            {costIsPartial && ". + means some costs are unknown"}
          </small>
        </dd>
      </div>
      <div>
        <dt>Typical time</dt>
        <dd>{typicalSeconds === null ? "–" : formatSeconds(typicalSeconds)}</dd>
      </div>
    </dl>
  );
}

function ReplyRow({ reply }: { reply: ReplySummary }) {
  const { aiCalls, browsers, problems, startedAt, finishedAt, status } = reply;
  const problem =
    reply.error ?? (problems > 0 ? `${problems} ${problems === 1 ? "step" : "steps"} failed` : null);
  return (
    <tr>
      <td className="nowrap">
        <span className={`dot ${status}`} title={STATUS_NAMES[status]}>
          <span className="visually-hidden">{STATUS_NAMES[status]}</span>
        </span>
        <time dateTime={startedAt}>
          {new Date(startedAt).toLocaleString([], {
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          })}
        </time>
      </td>
      <td>{reply.household ?? "Deleted"}</td>
      <td className="admin-message">
        <Link to="/observability/$replyId" params={{ replyId: reply.id }}>
          {reply.question || "(Only files)"}
        </Link>
        {problem && <small className="bad">{problem}</small>}
      </td>
      <td className="nowrap">
        {aiCalls} AI{browsers > 0 && `, ${browsers} browser${browsers === 1 ? "" : "s"}`}
      </td>
      <td className="nowrap number">
        {finishedAt ? formatSeconds(secondsBetween(startedAt, finishedAt)) : "Running"}
      </td>
      <td className="nowrap number">
        {formatCost(reply.aiCostUsd + reply.browserCostUsd, reply.costIsPartial)}
      </td>
    </tr>
  );
}
