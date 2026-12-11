import type { ReplySummary } from "./api";

// How the admin pages write times and costs.

/** Such as 0.1s, 12s or 1m 47s. */
export function formatSeconds(seconds: number): string {
  if (seconds < 9.95) return `${Math.max(0, seconds).toFixed(1)}s`;
  const whole = Math.round(seconds);
  return whole < 60 ? `${whole}s` : `${Math.floor(whole / 60)}m ${whole % 60}s`;
}

export const secondsBetween = (start: string, end: string) =>
  (Date.parse(end) - Date.parse(start)) / 1000;

/** Small amounts get more digits. A + means that part of the cost is unknown. */
export const formatCost = (usd: number, isPartial = false) =>
  `$${usd.toFixed(usd > 0 && usd < 0.1 ? 3 : 2)}${isPartial ? "+" : ""}`;

export const STATUS_NAMES: Record<ReplySummary["status"], string> = {
  running: "Running",
  done: "Done",
  failed: "Failed",
  stopped: "Stopped",
};
