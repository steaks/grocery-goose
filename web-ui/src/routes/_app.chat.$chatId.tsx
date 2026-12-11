import { createFileRoute } from "@tanstack/react-router";
import { ChatPage } from "../ChatPage";

export const Route = createFileRoute("/_app/chat/$chatId")({
  component: Chat,
});

function Chat() {
  return <ChatPage chatId={Route.useParams().chatId} />;
}
