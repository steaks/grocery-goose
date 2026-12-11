import { Router } from "express";
import { isId, readId, reply } from "../server/http.js";
import { getCallRequest, getReply, listHouseholds, listReplies } from "./db.js";

// Shows what the AI did, in every household. Nothing here changes anything.
// Open to anyone for now, even without a household. It has everyone's chats, so
// it needs a sign-in before the app goes online.

export const adminRoutes = Router();

/** The newest replies, and totals for all that match. */
adminRoutes.get(
  "/admin/replies",
  reply(async (req) => {
    const { days, householdId, problems, before } = req.query;
    return listReplies({
      days: Math.min(365, Math.max(1, Number(days) || 7)),
      householdId: isId(householdId) ? householdId : null,
      onlyProblems: problems === "true",
      before: typeof before === "string" && !Number.isNaN(Date.parse(before)) ? before : null,
    });
  }),
);

adminRoutes.get(
  "/admin/replies/:id",
  reply((req) => getReply(readId(req.params.id))),
);

/** Everything the AI was sent in one call. Separate because it can be long. */
adminRoutes.get(
  "/admin/calls/:id",
  reply(async (req) => ({ request: await getCallRequest(readId(req.params.id)) })),
);

adminRoutes.get(
  "/admin/households",
  reply(async () => ({ households: await listHouseholds() })),
);
