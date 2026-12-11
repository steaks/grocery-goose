import { getDatabase } from "../db/connection.js";

export interface ChatSummary {
  id: string;
  title: string;
  updatedAt: string;
}

/** The household's past chats, newest first. */
export async function listChats(householdId: string): Promise<ChatSummary[]> {
  const { rows } = await getDatabase().query<ChatSummary>(
    `SELECT id, title, updated_at AS "updatedAt" FROM chats
     WHERE household_id = $1 AND type = 'groceryList' ORDER BY updated_at DESC LIMIT 200`,
    [householdId],
  );
  return rows;
}
