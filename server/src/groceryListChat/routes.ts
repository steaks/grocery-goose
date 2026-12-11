import { Router } from "express";
import { sendMessage, startChat } from "../chatEngine/chat.js";
import { messageBody, readChatId, readMessage } from "../chatEngine/requests.js";
import { requireFavoriteStore } from "../households/db.js";
import { memberOf, reply, requireMember } from "../server/http.js";
import { listChats } from "./db.js";
import { groceryListInstructions } from "./prompt.js";
import { tools } from "./tools.js";

export const groceryListChatRoutes = Router();
groceryListChatRoutes.use("/grocery-list-chats", requireMember, messageBody);

groceryListChatRoutes.get(
  "/grocery-list-chats",
  reply(async (_req, res) => ({ chats: await listChats(memberOf(res).householdId) })),
);

groceryListChatRoutes.post(
  "/grocery-list-chats",
  reply(async (req, res) => {
    const member = memberOf(res);
    await requireFavoriteStore(member.householdId);
    const instructions = await groceryListInstructions(member);
    const { text, fileIds } = readMessage(req);
    return { id: await startChat("groceryList", member, text, fileIds, instructions, tools) };
  }),
);

groceryListChatRoutes.post(
  "/grocery-list-chats/:id/messages",
  reply(async (req, res) => {
    const member = memberOf(res);
    const chatId = await readChatId(req, res, "groceryList");
    await requireFavoriteStore(member.householdId);
    const instructions = await groceryListInstructions(member);
    const { text, fileIds } = readMessage(req);
    await sendMessage(chatId, member.memberId, text, fileIds, instructions, tools);
  }),
);
