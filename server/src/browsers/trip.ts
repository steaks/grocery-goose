import { setTimeout as sleep } from "node:timers/promises";
import { BrowserUse, BrowserUseError } from "browser-use-sdk/v4";
import { openProfile, type SavedProfile } from "./profiles.js";
import { tabRule } from "./prompt.js";
import { createStepReader, type Step } from "./steps.js";

/** A task being done by a Browser Use cloud browser. */
export interface Trip {
  text: string;
  status: "running" | "done" | "stopped" | "failed";
  answer: string | null;
  error: string | null;
  /** Anyone with this link can control the browser while it is open. */
  liveUrl: string | null;
  costUsd: string | null;
  steps: Step[];
}

interface TripOptions {
  /** Added to the end of the task. */
  rules: string;
  profile: SavedProfile | null;
  /** Runs as the browser makes progress. */
  onChange: () => void;
}

/** How long to keep trying when Browser Use is at its limit of browsers at once. */
const MAX_WAIT_MS = 2 * 60_000;
const RETRY_EVERY_MS = 15_000;

const running = new Set<Trip>();
const runIds = new WeakMap<Trip, string>();

/** Browser Use's id for a trip, or null if it didn't get that far. */
export const getRunId = (trip: Trip): string | null => runIds.get(trip) ?? null;

function createClient(): BrowserUse {
  const apiKey = process.env.BROWSER_USE_API_KEY;
  if (!apiKey) {
    throw new Error(
      "Add BROWSER_USE_API_KEY to server/.env, then restart the backend.",
    );
  }
  return new BrowserUse({ apiKey, baseUrl: process.env.BROWSER_USE_BASE_URL });
}

/** Sends out the browser. `finished` resolves when it ends, however it ends. */
export function startTrip(
  text: string,
  options: TripOptions,
): {
  trip: Trip;
  /** The whole task, with the rules added. */
  sentTask: string;
  /** Browser Use's model, which decides what to click. */
  model: string;
  finished: Promise<void>;
} {
  if (!text.trim()) throw new Error("The task is empty");

  const client = createClient();
  const trip: Trip = {
    text: text.trim(),
    status: "running",
    answer: null,
    error: null,
    liveUrl: null,
    costUsd: null,
    steps: [],
  };
  const sentTask = `${trip.text}\n\n${tabRule()}\n${options.rules}`;
  const model = process.env.BROWSER_USE_MODEL || "bu-4.0";
  running.add(trip);
  const finished = follow(client, trip, sentTask, model, options)
    .catch((error) => {
      console.error("Browser Use run failed:", error);
      if (trip.status === "running") trip.status = "failed";
      trip.error = describeBrowserError(error);
    })
    .finally(() => running.delete(trip));
  return { trip, sentTask, model, finished };
}

async function follow(
  client: BrowserUse,
  trip: Trip,
  task: string,
  model: string,
  { profile, onChange }: TripOptions,
): Promise<void> {
  const startRun = (profileId: string | null) =>
    client.runs.create({
      task,
      model,
      maxCostUsd: process.env.BROWSER_USE_MAX_COST_USD || 1,
      browserSettings: {
        proxyCountryCode: "us",
        record: false,
        ...(profileId && { profileId }),
      },
    });
  const getProfileId = async (missingId?: string) => {
    if (!profile) return null;
    try {
      return await openProfile(client, profile, missingId);
    } catch (error) {
      console.error("Couldn't open the saved browser profile:", error);
      if (!profile.required) return null; // A lookup also works without one.
      throw new Error("Couldn't prepare the browser that remembers the stores. Try again.");
    }
  };
  const createRun = (profileId: string | null) =>
    whenFree(trip, onChange, () => startRun(profileId));
  const profileId = await getProfileId();
  const run = await createRun(profileId).catch(async (error) => {
    // The profile was deleted at Browser Use, so start a new one.
    if (!profileId || !isNotFound(error)) throw error;
    return createRun(await getProfileId(profileId));
  });
  if (!run) return; // Stopped while waiting.
  runIds.set(trip, run.id);
  // Stop was pressed while the run was being created.
  if (trip.status === "stopped") await client.runs.cancel(run.id);

  const readSteps = createStepReader();
  let after: number | undefined;
  let problems = 0;
  while (true) {
    try {
      // Read the status first, so the last events are fetched after the run ends.
      const { status } = await client.runs.status(run.id);
      const page = await client.runs.events(run.id, { after });
      problems = 0;
      for (const event of page.events) {
        if (event.type === "browser.ready" || event.type === "browser.reattached") {
          trip.liveUrl = toLiveUrl(event.data.live_view_url);
        }
        for (const step of readSteps(event.type, event.data)) {
          if (trip.steps.at(-1)?.text === step.text) continue;
          trip.steps.push({ time: event.ts, ...step });
        }
      }
      if (page.events.length > 0) onChange();
      after = page.nextAfter ?? after;
      if (page.hasMore) continue;
      if (["completed", "failed", "cancelled"].includes(status)) break;
    } catch (error) {
      // The run carries on without us, so ride out brief connection problems.
      if (++problems >= 5) throw error;
    }
    await sleep(2000);
  }

  const summary = await client.runs.get(run.id);
  trip.costUsd = summary.totalCostUsd;
  trip.answer = summary.result;
  trip.error = summary.error;
  if (trip.status !== "stopped") {
    trip.status =
      summary.status === "completed"
        ? "done"
        : summary.status === "cancelled"
          ? "stopped"
          : "failed";
  }
}

/**
 * Tries again while Browser Use is at its limit of browsers at once, or of
 * requests. Returns null if the trip is stopped while waiting.
 */
async function whenFree<T>(
  trip: Trip,
  onChange: () => void,
  start: () => Promise<T>,
): Promise<T | null> {
  const giveUpAt = Date.now() + MAX_WAIT_MS;
  for (let waited = false; ; waited = true) {
    try {
      return await start();
    } catch (error) {
      const isBusy = error instanceof BrowserUseError && error.statusCode === 429;
      if (!isBusy) throw error;
      if (Date.now() + RETRY_EVERY_MS > giveUpAt) {
        throw new Error(
          "Browser Use was busy with other browsers for 2 minutes, so this one couldn't start. Try again in a few minutes.",
        );
      }
    }
    if (!waited) {
      trip.steps.push({
        time: new Date().toISOString(),
        kind: "thought",
        text: "Browser Use is busy with other browsers, so this one is waiting for a turn.",
      });
      onChange();
    }
    // Checks every second, so that Stop works right away.
    for (let ms = 0; ms < RETRY_EVERY_MS; ms += 1000) {
      if (trip.status === "stopped") return null;
      await sleep(1000);
    }
    if (trip.status === "stopped") return null;
  }
}

const isNotFound = (error: unknown) =>
  error instanceof BrowserUseError && error.statusCode === 404;

/** Stops every browser, since one left running would keep using credit with nobody watching. */
export async function onStop(): Promise<void> {
  // Gives up after 3 seconds, so a slow Browser Use can't hold up the shutdown.
  await Promise.race([Promise.allSettled([...running].map(stopTrip)), sleep(3000)]);
}

export async function stopTrip(trip: Trip): Promise<void> {
  if (trip.status !== "running") return;
  const runId = runIds.get(trip);
  if (runId) await createClient().runs.cancel(runId);
  if (trip.status === "running") trip.status = "stopped";
}

function toLiveUrl(value: unknown): string | null {
  if (typeof value !== "string" || !URL.canParse(value)) return null;
  return new URL(value).protocol === "https:" ? value : null;
}

export function describeBrowserError(error: unknown): string {
  if (error instanceof BrowserUseError) {
    if (error.statusCode === 401) {
      return "Browser Use rejected the key. Check BROWSER_USE_API_KEY in server/.env.";
    }
    if (error.statusCode === 402) return `Not enough Browser Use credit: ${error.message}`;
  }
  return error instanceof Error ? error.message : String(error);
}
