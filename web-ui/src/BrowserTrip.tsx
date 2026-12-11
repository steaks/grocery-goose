import { useEffect, useRef } from "react";
import type { Trip } from "./api";

/** The live browser, what it was asked to do, and what it has done so far. */
export function BrowserTrip({ task, trip }: { task: string; trip: Trip }) {
  const running = trip.status === "running";

  return (
    <div className={running ? "trip running" : "trip"}>
      {trip.status === "stopped" && <p role="status">Stopped.</p>}
      {trip.error && <p role="alert">{trip.error}</p>}
      {trip.status === "failed" && !trip.error && (
        <p role="alert">The browser couldn't finish.</p>
      )}

      {running &&
        (trip.liveUrl ? (
          <figure>
            <figcaption className="working">Live view</figcaption>
            <iframe title="Live view" src={trip.liveUrl} allow="autoplay" />
          </figure>
        ) : (
          <p role="status" className="working">Opening the browser…</p>
        ))}

      <BrowserLog task={task} steps={trip.steps} />
    </div>
  );
}

/** The instructions, followed by each step. */
export function BrowserLog({ task, steps = [] }: { task: string; steps?: Trip["steps"] }) {
  const listRef = useRef<HTMLOListElement>(null);
  // Follow new steps, unless the reader has scrolled up to an earlier one.
  const atEndRef = useRef(true);
  useEffect(() => {
    if (steps.length === 0 || !atEndRef.current) return;
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [steps.length]);

  return (
    <details open>
      <summary>What it's doing</summary>
      <ol
        className="steps"
        ref={listRef}
        onScroll={({ currentTarget: list }) => {
          atEndRef.current =
            steps.length === 0 || list.scrollHeight - list.scrollTop - list.clientHeight < 20;
        }}
      >
        <li className="task">
          <strong>Instructions</strong>
          {task}
        </li>
        {steps.map((step, index) => (
          <li key={index} className={step.kind}>
            <time dateTime={step.time}>{new Date(step.time).toLocaleTimeString()}</time>
            {step.url ? (
              <a href={step.url} target="_blank" rel="noreferrer">
                {step.text}
              </a>
            ) : (
              step.text
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}
