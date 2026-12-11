// What the database library says when connecting takes too long.
const DATABASE_TIMEOUTS = [
  "timeout expired",
  "timeout exceeded when trying to connect",
  "Connection terminated due to connection timeout",
];

/** Explains an error to the person using the app. See `describeAiError` in llm/openrouter.ts for the AI's errors. */
export function describeError(error: unknown): string {
  const { code, message } = error as { code?: string; message?: string };
  switch (code) {
    case "28P01":
      return "The database rejected the username or password. Check DATABASE_USER and DATABASE_PASSWORD in server/.env.";
    case "3D000":
      return "That database doesn't exist yet. Create it, or check DATABASE_NAME in server/.env.";
    case "ENOTFOUND":
    case "ECONNREFUSED":
    case "ETIMEDOUT":
    case "EHOSTUNREACH":
      return `Couldn't reach the database (${code}). Check DATABASE_HOST in server/.env, and that the database is running.`;
    default:
      return message && DATABASE_TIMEOUTS.includes(message)
        ? "The database didn't answer in time. Check DATABASE_HOST in server/.env, and that the database is running."
        : message || code || String(error);
  }
}

/** An error's first line, which is usually enough to say what went wrong. */
export const firstLine = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).split("\n")[0]!;
