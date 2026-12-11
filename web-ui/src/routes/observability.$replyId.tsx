import { createFileRoute } from "@tanstack/react-router";
import { AdminReply } from "../AdminReply";

export const Route = createFileRoute("/observability/$replyId")({ component: Reply });

function Reply() {
  const { replyId } = Route.useParams();
  return <AdminReply key={replyId} id={replyId} />;
}
