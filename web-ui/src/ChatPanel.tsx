import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Fragment, useEffect, useRef } from "react";
import {
  type ChatEntry,
  chatsQuery,
  describeLocation,
  fileUrl,
  householdQuery,
  listQuery,
  sendHouseholdMessage,
  sendMessage,
  startChat,
  stopChat,
  type Store,
  type StoredFile,
  type TripEntry,
} from "./api";
import { Badge } from "./Badge";
import { BrowserLog, BrowserTrip } from "./BrowserTrip";
import { Composer } from "./Composer";
import { Markdown } from "./Markdown";
import { useChat } from "./useChat";

const LIST_ACTIONS = {
  read: "Read the",
  added: "Added to the",
  changed: "Changed on the",
  removed: "Removed from the",
  priced: "Saved prices on the",
};

export function ChatPanel({ chatId }: { chatId?: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { chat, problem: connectionProblem } = useChat(chatId);
  const busy = !!chat && chat.status !== "idle";
  const ready = !chatId || chat?.status === "idle";

  const stores = useQuery(householdQuery).data?.household?.stores ?? [];
  const canFinish = chat?.type === "household" && stores.length > 0;

  const { mutate, error } = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
  });

  async function send(text: string, fileIds: string[]) {
    if (chat?.type === "household") {
      await sendHouseholdMessage(text, fileIds);
    } else if (chatId) {
      await sendMessage(chatId, text, fileIds);
    } else {
      const { id } = await startChat(text, fileIds);
      await navigate({ to: "/chat/$chatId", params: { chatId: id } });
    }
    await queryClient.invalidateQueries(chatsQuery);
  }

  // Keep the newest text in view, unless the reader has scrolled up.
  const atEndRef = useRef(true);
  useEffect(() => {
    const onScroll = () => {
      const { scrollHeight, scrollTop, clientHeight } = document.documentElement;
      atEndRef.current = scrollHeight - scrollTop - clientHeight < 80;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    if (chat && atEndRef.current) window.scrollTo(0, document.documentElement.scrollHeight);
  }, [chat, canFinish]); // The finish button takes up room too.

  // The household's stores and grocery list change while this chat is going on.
  const countChanges = (tool: "favorite_stores" | "grocery_list") =>
    chat?.entries.filter((entry) => entry.role === "tool" && entry.tool === tool).length ?? 0;
  const storeChanges = countChanges("favorite_stores");
  const listChanges = countChanges("grocery_list");
  useEffect(() => {
    if (storeChanges > 0) void queryClient.invalidateQueries(householdQuery);
  }, [storeChanges, queryClient]);
  useEffect(() => {
    if (listChanges > 0) void queryClient.invalidateQueries(listQuery);
  }, [listChanges, queryClient]);

  const problem = connectionProblem ?? error?.message ?? chat?.error;
  const last = chat?.entries.at(-1);

  return (
    <section className={chatId ? "chat" : "chat new"}>
      {!chatId && (
        <>
          <h1>What are you shopping for?</h1>
          <p>I can add items to your grocery list, look up prices, or find recipes.</p>
        </>
      )}
      {chatId && !chat && !problem && <p role="status">Loading…</p>}
      {chat?.type === "household" && <StoresHeader stores={stores} />}

      <div role="log" aria-label="Conversation" aria-busy={chat?.status === "thinking"}>
        {groupTrips(chat?.entries ?? []).map(([entry, ...more]) => (
          <Fragment key={entry.id}>
            {entry.id === chat?.windowStartId && (
              <p className="window-start">
                This chat got long, so the AI no longer sees the messages above.
              </p>
            )}
            {entry.role !== "tool" ? (
              <Message entry={entry} />
            ) : entry.tool === "open_file" ? (
              <p className="tool-note">
                AI opened <a href={fileUrl(entry.fileId)} target="_blank" rel="noreferrer">{entry.name}</a> again
              </p>
            ) : entry.tool === "favorite_stores" ? (
              <p className="tool-note">
                {entry.action === "added" ? "Added" : "Removed"}: {entry.store}
              </p>
            ) : entry.tool === "grocery_list" ? (
              <p className="tool-note">
                {LIST_ACTIONS[entry.action]} grocery list{entry.items.length > 0 && `: ${entry.items.join("; ")}`}
              </p>
            ) : more.length === 0 ? (
              <TripCard entry={entry} />
            ) : (
              <div className="trips">
                {[entry, ...more].map((trip) => (
                  <TripCard key={trip.id} entry={trip as TripEntry} />
                ))}
              </div>
            )}
          </Fragment>
        ))}
      </div>

      {chat?.status === "thinking" && last?.role !== "assistant" && (
        <p role="status" className="working">Thinking…</p>
      )}
      {problem && <p role="alert">{problem}</p>}

      <Composer
        placeholder={
          chat?.type === "household"
            ? "Safeway on Broadway, and Costco"
            : "How much is a gallon of milk at Safeway and Kroger?"
        }
        disabled={!ready}
        onSend={send}
        onStop={busy ? () => mutate(() => stopChat(chat.id)) : undefined}
      >
        {canFinish && (
          <Link to="/" className="button primary finish">
            Finish and start chatting
          </Link>
        )}
      </Composer>
    </section>
  );
}

/** Keeps the choices in view. */
function StoresHeader({ stores }: { stores: Store[] }) {
  return (
    <header className="stores-header">
      <h1>Choose your favorite stores</h1>
      {stores.length > 0 && (
        <ul>
          {stores.map((store) => (
            <li key={store.id} className="store">
              <Badge name={store.name} />
              <span>
                <strong>{store.name}</strong>
                <small>{describeLocation(store)}</small>
              </span>
            </li>
          ))}
        </ul>
      )}
    </header>
  );
}

function Message({ entry }: { entry: Exclude<ChatEntry, { role: "tool" }> }) {
  return (
    <div className={`message ${entry.role}`}>
      <strong className="visually-hidden">{entry.role === "user" ? "You" : "AI"}</strong>
      {entry.role === "user" && entry.files.length > 0 && (
        <div className="files">
          {entry.files.map((file) => (
            <FileView key={file.id} file={file} />
          ))}
        </div>
      )}
      {entry.role === "assistant" ? (
        <Markdown text={entry.text} />
      ) : (
        entry.text && <p>{entry.text}</p>
      )}
    </div>
  );
}

function FileView({ file }: { file: StoredFile }) {
  return (
    <a href={fileUrl(file.id)} target="_blank" rel="noreferrer">
      {file.type.startsWith("image/") ? (
        <img src={fileUrl(file.id)} alt={file.name} />
      ) : (
        file.name
      )}
    </a>
  );
}

/** Puts browsers that work at the same time together. Everything else is by itself. */
function groupTrips(entries: ChatEntry[]): [ChatEntry, ...ChatEntry[]][] {
  const isTrip = (entry?: ChatEntry) => entry?.role === "tool" && entry.tool === "use_browser";
  const groups: [ChatEntry, ...ChatEntry[]][] = [];
  for (const entry of entries) {
    const group = groups.at(-1);
    if (group && isTrip(entry) && isTrip(group[0])) group.push(entry);
    else groups.push([entry]);
  }
  return groups;
}

function TripCard({ entry }: { entry: TripEntry }) {
  return (
    <div className="message browser">
      <strong>{entry.label || "Browser"}</strong>
      {entry.error && <p role="alert">{entry.error}</p>}
      {entry.trip ? (
        <BrowserTrip task={entry.task} trip={entry.trip} />
      ) : (
        <BrowserLog task={entry.task} />
      )}
    </div>
  );
}
