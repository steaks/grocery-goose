import { Router } from "express";
import { sendMessage } from "../chatEngine/chat.js";
import { messageBody, readMessage } from "../chatEngine/requests.js";
import { memberOf, reply, requireMember } from "../server/http.js";
import { openHouseholdChat } from "./db.js";
import { householdInstructions } from "./prompt.js";
import { tools } from "./tools.js";

// A household has only one of these chats, so the addresses don't need its id.

export const householdChatRoutes = Router();
householdChatRoutes.use("/household-chat", requireMember, messageBody);

householdChatRoutes.post(
  "/household-chat",
  reply(async (_req, res) => ({ chatId: await openHouseholdChat(memberOf(res).householdId) })),
);

householdChatRoutes.post(
  "/household-chat/messages",
  reply(async (req, res) => {
    const member = memberOf(res);
    const chatId = await openHouseholdChat(member.householdId);
    const instructions = await householdInstructions(member);
    const { text, fileIds } = readMessage(req);
    await sendMessage(chatId, member.memberId, text, fileIds, instructions, tools);
  }),
);
