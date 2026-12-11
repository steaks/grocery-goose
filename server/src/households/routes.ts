import express, { type Response, Router } from "express";
import {
  findMember,
  forgetMember,
  memberOf,
  readId,
  readToken,
  rememberMember,
  reply,
  requireMember,
} from "../server/http.js";
import {
  addMember,
  changeInviteCode,
  createHousehold,
  endSession,
  getHousehold,
  getInvite,
  joinHousehold,
  removeFavoriteStore,
  removeMember,
  updateHousehold,
} from "./db.js";

export const householdRoutes = Router();
householdRoutes.use(["/household", "/households", "/invites"], express.json());

const current = async (res: Response) => ({ household: await getHousehold(memberOf(res)) });

/** The household this browser belongs to, or null if it hasn't joined one. */
householdRoutes.get(
  "/household",
  reply(async (req) => {
    const member = await findMember(req);
    return { household: member && (await getHousehold(member)) };
  }),
);

householdRoutes.post(
  "/households",
  reply(async (req, res) => {
    const { name, postalCode, memberName } = req.body ?? {};
    const { token, chatId } = await createHousehold({ name, postalCode, memberName });
    rememberMember(res, token);
    return { chatId };
  }),
);

householdRoutes.get(
  "/invites/:code",
  reply(async (req) => {
    const { name, members } = await getInvite(req.params.code!);
    return { name, members };
  }),
);

householdRoutes.post(
  "/invites/:code/join",
  reply(async (req, res) => {
    const { memberId, name } = req.body ?? {};
    rememberMember(res, await joinHousehold(req.params.code!, { memberId, name }));
  }),
);

/** Makes this browser forget the household. The member stays in it. */
householdRoutes.delete(
  "/session",
  reply(async (req, res) => {
    const token = readToken(req);
    if (token) await endSession(token);
    forgetMember(res);
  }),
);

householdRoutes.use("/household", requireMember);

householdRoutes.put(
  "/household",
  reply(async (req, res) => {
    const { name, postalCode } = req.body ?? {};
    await updateHousehold(memberOf(res).householdId, { name, postalCode });
    return current(res);
  }),
);

householdRoutes.post(
  "/household/members",
  reply(async (req, res) => {
    await addMember(memberOf(res).householdId, req.body?.name);
    return current(res);
  }),
);

householdRoutes.delete(
  "/household/members/:id",
  reply(async (req, res) => {
    await removeMember(memberOf(res), readId(req.params.id));
    return current(res);
  }),
);

householdRoutes.delete(
  "/household/stores/:id",
  reply(async (req, res) => {
    await removeFavoriteStore(memberOf(res).householdId, readId(req.params.id));
    return current(res);
  }),
);

householdRoutes.post(
  "/household/invite-code",
  reply(async (_req, res) => {
    await changeInviteCode(memberOf(res).householdId);
    return current(res);
  }),
);
