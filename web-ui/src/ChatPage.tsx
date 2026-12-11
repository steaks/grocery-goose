import { useQuery } from "@tanstack/react-query";
import { Navigate } from "@tanstack/react-router";
import { householdQuery, openStoresChat } from "./api";
import { ChatPanel } from "./ChatPanel";

export function ChatPage({ chatId }: { chatId?: string }) {
  const household = useQuery(householdQuery).data?.household;
  if (household?.stores.length === 0 && !chatId) return <GoToStoresChat />;
  // The key gives each chat its own draft message.
  return <ChatPanel key={chatId ?? "new"} chatId={chatId} />;
}

/** A household needs a favorite store before it can start other chats. */
function GoToStoresChat() {
  const { data, error } = useQuery({
    queryKey: ["stores-chat"],
    queryFn: openStoresChat,
    gcTime: 0,
  });
  if (data) return <Navigate to="/chat/$chatId" params={{ chatId: data.chatId }} replace />;
  return error ? <p role="alert">{error.message}</p> : <p role="status">Loading…</p>;
}
