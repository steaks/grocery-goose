import { createFileRoute } from "@tanstack/react-router";
import { InvitePage } from "../InvitePage";

export const Route = createFileRoute("/join/$code")({ component: Join });

function Join() {
  const { code } = Route.useParams();
  return <InvitePage key={code} code={code} />;
}
