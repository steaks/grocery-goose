import { createFileRoute } from "@tanstack/react-router";
import { AdminReplies } from "../AdminReplies";
import type { ReplyFilter } from "../api";

export const Route = createFileRoute("/observability/")({
  // The filters are in the address, so that going back keeps them.
  validateSearch: ({ days, householdId, problems, before }): ReplyFilter => ({
    days: Number(days) || undefined,
    householdId: typeof householdId === "string" ? householdId : undefined,
    problems: problems === true || undefined,
    before: typeof before === "string" ? before : undefined,
  }),
  component: Replies,
});

function Replies() {
  return <AdminReplies filter={Route.useSearch()} />;
}
