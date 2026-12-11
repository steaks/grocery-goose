import { useEffect, useState } from "react";
import { type Chat, type ChatEvent, chatEventsUrl } from "./api";

function apply(chat: Chat | null, event: ChatEvent): Chat | null {
  if (event.type === "snapshot") return event.chat;
  if (!chat) return chat;
  switch (event.type) {
    case "status":
      return { ...chat, status: event.status, error: event.error };
    case "window":
      return { ...chat, windowStartId: event.windowStartId };
    case "entry": {
      const known = chat.entries.some(({ id }) => id === event.entry.id);
      return {
        ...chat,
        entries: known
          ? chat.entries.map((entry) => (entry.id === event.entry.id ? event.entry : entry))
          : [...chat.entries, event.entry],
      };
    }
    case "text":
      return {
        ...chat,
        entries: chat.entries.map((entry) =>
          entry.id === event.id && entry.role === "assistant"
            ? { ...entry, text: entry.text + event.text }
            : entry,
        ),
      };
    default:
      return chat;
  }
}

const SILENCE_LIMIT = 40_000; // The backend says something every 15 seconds.

/** Follows a chat live. Reconnects by itself, starting from a fresh snapshot. */
export function useChat(chatId: string | undefined) {
  const [chat, setChat] = useState<Chat | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!chatId) return;
    let source: EventSource;
    let retry: ReturnType<typeof setTimeout>;
    let silence: ReturnType<typeof setTimeout>;
    function reconnectIn(delay: number) {
      source.close();
      clearTimeout(silence);
      retry = setTimeout(connect, delay);
    }
    function connect() {
      const listen = () => {
        clearTimeout(silence);
        silence = setTimeout(() => reconnectIn(0), SILENCE_LIMIT);
      };
      listen();
      source = new EventSource(chatEventsUrl(chatId!));
      source.onmessage = ({ data }) => {
        listen();
        const event = JSON.parse(data) as ChatEvent;
        if (event.type === "unavailable") {
          source.close();
          clearTimeout(silence);
          setProblem(event.error);
          return;
        }
        setProblem(null);
        setChat((previous) => apply(previous, event));
      };
      source.onerror = () => {
        setProblem("Lost the connection to the backend. Trying again…");
        reconnectIn(2000);
      };
    }
    connect();
    return () => {
      source.close();
      clearTimeout(retry);
      clearTimeout(silence);
    };
  }, [chatId]);

  return { chat, problem };
}
