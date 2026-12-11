import pg from "pg";
import { describeError } from "../server/errors.js";

let pool: pg.Pool | null = null;

/** The shared database connections, opened the first time they're needed. */
export function getDatabase(): pg.Pool {
  if (pool) return pool;
  const { DATABASE_HOST: host, DATABASE_PASSWORD: password } = process.env;
  if (!host || !password) {
    throw new Error(
      "Add DATABASE_HOST and DATABASE_PASSWORD to server/.env, then restart the backend.",
    );
  }
  // On Cloud Run, the host is a /cloudsql/ socket, which never leaves the machine.
  const isLocal = ["localhost", "127.0.0.1", "::1"].includes(host) || host.startsWith("/");
  pool = new pg.Pool({
    host,
    password,
    port: Number(process.env.DATABASE_PORT || 5432),
    user: process.env.DATABASE_USER || "postgres",
    database: process.env.DATABASE_NAME || "playground",
    // Encrypted, but like psql's sslmode=require it doesn't check the server's
    // certificate: Cloud SQL signs its own, so checking needs a file from Google.
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: 5, // The smallest Cloud SQL size only allows about 25 in total.
    connectionTimeoutMillis: 10_000,
  });
  // Without this, a connection dropped while idle would crash the server.
  pool.on("error", (error) => console.error("Database connection lost:", error.message));
  return pool;
}

/** Runs several queries so that either all of them count, or none do. */
export async function inTransaction<T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getDatabase().connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Fails if the database can't be used. */
async function checkDatabase(): Promise<void> {
  await getDatabase().query("SELECT 1");
}

/** Reports whether the database works. Nothing needs it to start, so a problem is only logged. */
export function onStart(): void {
  checkDatabase().then(
    () => console.log("Connected to the database"),
    (error) => console.error(`Database: ${describeError(error)}`),
  );
}
