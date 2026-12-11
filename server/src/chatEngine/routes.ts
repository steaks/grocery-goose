import { type Response, Router } from "express";
import { describeError } from "../server/errors.js";
import { reply, requireMember } from "../server/http.js";
import { stopChat } from "./chat.js";
import { watchChat } from "./live.js";
import { readChatId } from "./requests.js";

// What works the same for every chat. Each type of chat has its own routes for messages.

export const chatRoutes = Router();
chatRoutes.use("/chats", requireMember);

chatRoutes.post(
  "/chats/:id/stop",
  reply(async (req, res) => stopChat(await readChatId(req, res))),
);

const openStreams = new Set<Response>();

/** Ends the live connections, so that pages know to reconnect. */
export function onStop(): void {
  for (const res of openStreams) res.end();
}

/** The chat as it happens, as server-sent events. */
chatRoutes.get("/chats/:id/events", async (req, res) => {
  const send = (event: object) => res.write(`data: ${JSON.stringify(event)}\n\n`);
  let closed = false;
  let stop: (() => void) | null = null;
  // Keeps the connection from being closed as idle, and tells the page it's alive.
  const heartbeat = setInterval(() => send({ type: "ping" }), 15_000);
  openStreams.add(res);
  res.on("close", () => {
    closed = true;
    openStreams.delete(res);
    clearInterval(heartbeat);
    stop?.();
  });
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  try {
    stop = await watchChat(await readChatId(req, res), send);
    if (closed) stop();
  } catch (error) {
    send({ type: "unavailable", error: describeError(error) });
    res.end();
  }
});
