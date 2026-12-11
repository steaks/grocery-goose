import { randomUUID } from "node:crypto";
import { describeBrowserError, getRunId, startTrip, type Trip } from "../../browsers/trip.js";
import { getBrowserProfile, saveBrowserProfile } from "../../households/db.js";
import { saveToolMessage, type TripDetails } from "../db.js";
import { type ChatEntry, type LiveChat, setStatus, show } from "../live.js";
import type { Tool } from "../tools.js";

interface BrowserOptions {
  /** Added to the end of the AI's task. */
  rules: (task: string) => string;
  /** Whether the trip is pointless without the browser that remembers the stores. */
  needsProfile: boolean;
  parallel: boolean;
}

const MAX_REPORT_CHARS = 20_000;

/** Sends out a browser. Each chat says what it's for. */
export const useBrowserTool = (options: BrowserOptions): Tool => ({
  definition: {
    name: "use_browser",
    description:
      "Send out a web browser to look something up on websites, such as prices at online stores. Takes a minute or more and returns a written report.",
    parameters: {
      type: "object",
      properties: {
        label: {
          type: "string",
          description: "The store or website it's for, such as Safeway. Shown as a heading.",
        },
        task: {
          type: "string",
          description:
            "Complete instructions in plain language: what to find, and on which website. For prices, include the brand, size and variety, and ask for nothing beyond what the person wants. Ask for both the member price and the regular price if a store shows both.",
        },
      },
      required: ["task"],
      additionalProperties: false,
    },
  },
  run: (chat, callId, input) => useBrowser(chat, callId, input, options),
  parallel: options.parallel,
});

async function useBrowser(
  chat: LiveChat,
  callId: string,
  input: Record<string, unknown>,
  { rules, needsProfile }: BrowserOptions,
): Promise<void> {
  const id = randomUUID();
  const task = typeof input.task === "string" ? input.task.replaceAll("\0", "").trim() : "";
  if (!task) {
    return saveToolMessage(chat.id, id, callId, "Error: task must describe what to find.", null);
  }

  const entry: ChatEntry & TripDetails = {
    id,
    role: "tool",
    tool: "use_browser",
    ...(typeof input.label === "string" && { label: input.label.trim().slice(0, 60) }),
    task,
    trip: null,
    error: null,
  };
  let trip: Trip | null = null;
  let sentTask: string | undefined;
  let model: string | undefined;
  const save = (content: string | null) => {
    const { id: _id, role: _role, ...details } = entry;
    // These stay out of `entry`, which the page gets.
    const saved = { ...details, sentTask, runId: trip && getRunId(trip), model };
    return saveToolMessage(chat.id, id, callId, content, saved);
  };

  await save(null);
  if (chat.abort.signal.aborted) return save("Not done: the person pressed Stop.");
  setStatus(chat, "browsing");
  const { householdId } = chat;
  let result: string;
  try {
    const started = startTrip(task, {
      rules: rules(task),
      profile: householdId
        ? {
            owner: householdId,
            required: needsProfile,
            load: () => getBrowserProfile(householdId),
            save: (profileId) => saveBrowserProfile(householdId, profileId),
          }
        : null,
      onChange: () => show(chat, entry),
    });
    trip = started.trip;
    sentTask = started.sentTask;
    model = started.model;
    entry.trip = trip;
    chat.trips.add(trip);
    show(chat, entry);
    await started.finished;
    result = report(trip);
  } catch (error) {
    entry.error = describeBrowserError(error);
    result = `The browser could not start: ${entry.error}`;
  } finally {
    if (trip) chat.trips.delete(trip);
  }
  show(chat, entry);
  return save(result);
}

function report(trip: Trip): string {
  if (trip.status === "stopped") return "The person stopped the browser before it finished.";
  return JSON.stringify({
    status: trip.status,
    report: trip.answer?.slice(0, MAX_REPORT_CHARS) ?? null,
    error: trip.error,
  });
}
