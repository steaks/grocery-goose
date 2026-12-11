import { randomUUID } from "node:crypto";
import type pg from "pg";
import { inTransaction } from "../db/connection.js";

/** The household's chat for choosing its favorite stores, started if there isn't one. */
export async function openHouseholdChat(householdId: string): Promise<string> {
  return inTransaction((client) => startHouseholdChat(client, householdId));
}

/** For use inside a transaction. */
export async function startHouseholdChat(
  client: pg.PoolClient,
  householdId: string,
): Promise<string> {
  const { rows: added } = await client.query<{ id: string }>(
    `INSERT INTO chats (title, household_id, type) VALUES ('Favorite stores', $1, 'household')
     ON CONFLICT (household_id) WHERE type = 'household' DO NOTHING RETURNING id`,
    [householdId],
  );
  if (added[0]) {
    const greeting = "Tell me which grocery stores you shop at.";
    await client.query(
      "INSERT INTO messages (id, chat_id, role, content) VALUES ($1, $2, 'assistant', $3)",
      [randomUUID(), added[0].id, greeting],
    );
    return added[0].id;
  }
  const { rows } = await client.query<{ id: string }>(
    "SELECT id FROM chats WHERE household_id = $1 AND type = 'household'",
    [householdId],
  );
  return rows[0]!.id;
}
