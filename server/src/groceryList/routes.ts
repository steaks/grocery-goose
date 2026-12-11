import express, { type Response, Router } from "express";
import { memberOf, readId, reply, requireMember } from "../server/http.js";
import { addItems, changeItems, finishList, listItems, removeItems } from "./db.js";

export const listRoutes = Router();
listRoutes.use("/list", requireMember, express.json());

const current = async (res: Response) => ({ items: await listItems(memberOf(res).householdId) });

/** The household's open grocery list. */
listRoutes.get(
  "/list",
  reply((_req, res) => current(res)),
);

listRoutes.post(
  "/list/items",
  reply(async (req, res) => {
    const { name, details, quantity } = req.body ?? {};
    await addItems(memberOf(res), [{ name, details, quantity }]);
  }),
);

listRoutes.patch(
  "/list/items/:id",
  reply(async (req, res) => {
    const { quantity, checked } = req.body ?? {};
    const id = readId(req.params.id);
    await changeItems(memberOf(res).householdId, [{ id, quantity, checked }]);
  }),
);

listRoutes.delete(
  "/list/items/:id",
  reply(async (req, res) => {
    await removeItems(memberOf(res).householdId, [readId(req.params.id)]);
  }),
);

listRoutes.post(
  "/list/finish",
  reply(async (_req, res) => finishList(memberOf(res))),
);
