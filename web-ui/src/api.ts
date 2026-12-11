import { type QueryClient, queryOptions } from "@tanstack/react-query";

async function request<T>(
  path: string,
  method = "GET",
  body?: object,
): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    ...(body instanceof Blob
      ? { headers: { "Content-Type": body.type || "application/octet-stream" }, body }
      : body && {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
  });
  if (!res.ok) {
    const problem = await res.json().catch(() => null);
    throw new Error(problem?.error ?? `Request to ${path} failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

/** A browser task, and what it has done so far. */
export interface Trip {
  text: string;
  status: "running" | "done" | "stopped" | "failed";
  answer: string | null;
  error: string | null;
  liveUrl: string | null;
  costUsd: string | null;
  steps: {
    time: string;
    kind: "action" | "thought" | "problem";
    text: string;
    url?: string;
  }[];
}

export interface StoredFile {
  id: string;
  name: string;
  type: string;
  size: number;
}

/** The AI looked at an earlier file again. */
export interface OpenFileEntry {
  id: string;
  role: "tool";
  tool: "open_file";
  fileId: string;
  name: string;
}

/** The AI changed the household's favorite stores. */
export interface StoreEntry {
  id: string;
  role: "tool";
  tool: "favorite_stores";
  action: "added" | "removed";
  store: string;
}

/** The AI read or changed the household's grocery list. */
export interface ListEntry {
  id: string;
  role: "tool";
  tool: "grocery_list";
  action: "read" | "added" | "changed" | "removed" | "priced";
  /** What was changed. Empty when it was only read. */
  items: string[];
}

export interface TripEntry {
  id: string;
  role: "tool";
  tool: "use_browser";
  /** Which website it's for. Older trips don't have one. */
  label?: string;
  task: string;
  trip: Trip | null;
  error: string | null;
}

export type ChatEntry =
  | { id: string; role: "user"; text: string; files: StoredFile[] }
  | { id: string; role: "assistant"; text: string }
  | OpenFileEntry
  | StoreEntry
  | ListEntry
  | TripEntry;

export interface Chat {
  id: string;
  /** "household" is the household's one chat for choosing favorite stores. */
  type: "groceryList" | "household";
  status: "idle" | "thinking" | "browsing";
  error: string | null;
  entries: ChatEntry[];
  /** The first message the AI still sees, or null if it sees them all. */
  windowStartId: string | null;
}

export type ChatEvent =
  | { type: "snapshot"; chat: Chat }
  | { type: "status"; status: Chat["status"]; error: string | null }
  | { type: "window"; windowStartId: string | null }
  | { type: "entry"; entry: ChatEntry }
  | { type: "text"; id: string; text: string }
  | { type: "ping" }
  | { type: "unavailable"; error: string };

export interface ChatSummary {
  id: string;
  title: string;
  updatedAt: string;
}

export const chatsQuery = queryOptions({
  queryKey: ["chats"],
  queryFn: () => request<{ chats: ChatSummary[] }>("/grocery-list-chats"),
});

const chatPath = (id: string) => `/chats/${encodeURIComponent(id)}`;

export const chatEventsUrl = (id: string) => `/api${chatPath(id)}/events`;

export const startChat = (text: string, fileIds: string[]) =>
  request<{ id: string }>("/grocery-list-chats", "POST", { text, fileIds });

/** Sends a message in a chat about the grocery list. */
export const sendMessage = (chatId: string, text: string, fileIds: string[]) =>
  request<object>(`/grocery-list-chats/${encodeURIComponent(chatId)}/messages`, "POST", {
    text,
    fileIds,
  });

/** Sends a message in the household's chat for choosing favorite stores. */
export const sendHouseholdMessage = (text: string, fileIds: string[]) =>
  request<object>("/household-chat/messages", "POST", { text, fileIds });

export const stopChat = (chatId: string) =>
  request<object>(`${chatPath(chatId)}/stop`, "POST");

export const fileUrl = (id: string) => `/api/files/${id}`;

export async function uploadFile(name: string, data: Blob): Promise<StoredFile> {
  const { file } = await request<{ file: StoredFile }>(
    `/files?name=${encodeURIComponent(name)}`,
    "POST",
    data,
  );
  return file;
}

export const discardFile = (id: string) =>
  request<object>(`/files/${id}`, "DELETE");

export interface Store {
  id: string;
  name: string;
  website: string;
  address: string | null;
  postalCode: string | null;
  addressVerified: boolean;
}

/** Where a store is, and whether that could be verified. */
export const describeLocation = ({ address, postalCode, addressVerified }: Store) =>
  [address, postalCode].filter(Boolean).join(" ") +
  (address && !addressVerified ? " (address not verified)" : "");

export interface Household {
  id: string;
  name: string;
  postalCode: string | null;
  inviteCode: string | null;
  /** Which of the members this browser belongs to. */
  memberId: string;
  members: { id: string; name: string }[];
  stores: Store[];
}

export type HouseholdResponse = { household: Household | null };

export const householdQuery = queryOptions({
  queryKey: ["household"],
  queryFn: () => request<HouseholdResponse>("/household"),
});

export const createHousehold = (input: {
  name: string;
  postalCode: string;
  memberName: string;
}) => request<{ chatId: string }>("/households", "POST", input);

/** Forgets what was loaded for one household, so another one can't show it. */
export function clearHouseholdData(queryClient: QueryClient) {
  queryClient.removeQueries(chatsQuery);
  queryClient.removeQueries(listQuery);
}

export interface Invite {
  name: string;
  members: { id: string; name: string }[];
}

const invitePath = (code: string) => `/invites/${encodeURIComponent(code)}`;

export const getInvite = (code: string) => request<Invite>(invitePath(code));

export const joinHousehold = (code: string, who: { memberId: string } | { name: string }) =>
  request<object>(`${invitePath(code)}/join`, "POST", who);

export const leaveBrowser = () => request<object>("/session", "DELETE");

export const updateHousehold = (input: { name: string; postalCode: string }) =>
  request<HouseholdResponse>("/household", "PUT", input);

export const addMember = (name: string) =>
  request<HouseholdResponse>("/household/members", "POST", { name });

export const removeMember = (id: string) =>
  request<HouseholdResponse>(`/household/members/${id}`, "DELETE");

/** Finds the chat for choosing favorite stores, or starts it. */
export const openStoresChat = () =>
  request<{ chatId: string }>("/household-chat", "POST");

export const removeStore = (id: string) =>
  request<HouseholdResponse>(`/household/stores/${id}`, "DELETE");

export const changeInviteCode = () =>
  request<HouseholdResponse>("/household/invite-code", "POST");

/** What was last found for an item at one of the favorite stores. */
export interface ItemPrice {
  storeId: string;
  store: string;
  /** What was found, such as Lucerne 2% Milk, 1 gal. */
  product: string | null;
  url: string | null;
  /** Null if the store didn't have it. */
  price: number | null;
  /** With the store's card. */
  memberPrice: number | null;
  /** "each", or a weight such as "lb". */
  pricePer: string;
  /** Why there's no price, or how the product differs from the list. */
  note: string | null;
  foundAt: string;
}

export interface GroceryItem {
  id: string;
  name: string;
  /** Size, variety or brand. */
  details: string | null;
  quantity: number;
  /** Whether it's in the cart. */
  checked: boolean;
  addedBy: string | null;
  prices: ItemPrice[];
}

export type ListResponse = { items: GroceryItem[] };

/** The household's open grocery list. */
export const listQuery = queryOptions({
  queryKey: ["list"],
  queryFn: () => request<ListResponse>("/list"),
});

export const addItem = (item: { name: string; details: string }) =>
  request<object>("/list/items", "POST", item);

export const changeItem = (id: string, changes: { quantity?: number; checked?: boolean }) =>
  request<object>(`/list/items/${id}`, "PATCH", changes);

export const removeItem = (id: string) => request<object>(`/list/items/${id}`, "DELETE");

export const finishList = () => request<object>("/list/finish", "POST");

// The admin page

/** Everything the AI did to answer one message. */
export interface ReplySummary {
  id: string;
  household: string | null;
  /** Who sent the message. */
  member: string | null;
  chatType: Chat["type"];
  question: string;
  status: "running" | "done" | "failed" | "stopped";
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  aiCalls: number;
  browsers: number;
  aiCostUsd: number;
  browserCostUsd: number;
  /** Whether the real cost is higher, because part of it is unknown. */
  costIsPartial: boolean;
  /** AI calls, tools and browsers that failed, even if the reply didn't. */
  problems: number;
}

export interface RepliesResponse {
  totals: {
    replies: number;
    failed: number;
    aiCostUsd: number;
    browserCostUsd: number;
    costIsPartial: boolean;
    /** Half of the finished replies were faster than this. */
    typicalSeconds: number | null;
  };
  replies: ReplySummary[];
  hasMore: boolean;
}

/** One request to the AI. Null counts and costs are unknown. */
export interface AiCall {
  id: string;
  generationId: string | null;
  model: string;
  finishReason: string | null;
  error: string | null;
  promptTokens: number | null;
  cachedTokens: number | null;
  cacheWriteTokens: number | null;
  completionTokens: number | null;
  reasoningTokens: number | null;
  costUsd: number | null;
  startedAt: string;
  finishedAt: string | null;
  text: string | null;
  toolCalls: { id: string; function: { name: string; arguments: string } }[] | null;
}

/** Something the AI did between its calls. */
export interface ToolUse {
  id: string;
  name: string;
  input: string | null;
  /** What the AI was told. Null until it finishes. */
  result: string | null;
  details:
    | (Omit<TripEntry, "id" | "role"> & { sentTask?: string; runId?: string | null; model?: string | null })
    | { tool: "open_file" | "favorite_stores" | "grocery_list" }
    | null;
  failed: boolean;
  startedAt: string;
  finishedAt: string | null;
}

export interface ReplyDetails {
  reply: ReplySummary;
  calls: AiCall[];
  tools: ToolUse[];
  files: StoredFile[];
  /** The database's clock. */
  now: string;
}

type SentPart =
  | { type: "text"; text: string }
  | { type: "stored_file"; id?: string; name?: string };

export interface SentMessage {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | SentPart[] | null;
  tool_calls?: AiCall["toolCalls"];
}

/** What the AI was sent in one call. */
export interface SentRequest {
  messages: SentMessage[];
  tools: { function: { name: string; description?: string } }[];
}

/** Which replies to show. */
export interface ReplyFilter {
  days?: number;
  householdId?: string;
  problems?: boolean;
  before?: string;
}

/** Often while something is running, and now and then to notice new ones. */
const refreshEvery = (isRunning?: boolean) => (isRunning ? 2_000 : 10_000);

export const repliesQuery = (filter: ReplyFilter) =>
  queryOptions({
    queryKey: ["admin", "replies", filter],
    queryFn: () => {
      const values = Object.entries(filter).filter(([, value]) => value !== undefined);
      const search = new URLSearchParams(values.map(([key, value]) => [key, String(value)]));
      return request<RepliesResponse>(`/admin/replies?${search}`);
    },
    refetchInterval: ({ state }) =>
      refreshEvery(state.data?.replies.some(({ status }) => status === "running")),
  });

export const replyQuery = (id: string) =>
  queryOptions({
    queryKey: ["admin", "reply", id],
    queryFn: () => request<ReplyDetails>(`/admin/replies/${encodeURIComponent(id)}`),
    refetchInterval: ({ state }) =>
      state.data && state.data.reply.status !== "running" ? false : refreshEvery(true),
  });

export const sentRequestQuery = (callId: string) =>
  queryOptions({
    queryKey: ["admin", "call", callId],
    queryFn: () => request<{ request: SentRequest | null }>(`/admin/calls/${callId}`),
    staleTime: Infinity, // It never changes.
  });

export const householdsQuery = queryOptions({
  queryKey: ["admin", "households"],
  queryFn: () => request<{ households: { id: string; name: string }[] }>("/admin/households"),
});
