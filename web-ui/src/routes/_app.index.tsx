import { createFileRoute } from "@tanstack/react-router";
import { ChatPage } from "../ChatPage";

export const Route = createFileRoute("/_app/")({
  component: () => <ChatPage />,
});
