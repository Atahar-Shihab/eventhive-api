import { Pool, type PoolClient } from "pg";
import { env } from "./env";

const isLocalDatabase = (connectionString: string): boolean => {
  return (
    connectionString.includes("localhost") ||
    connectionString.includes("127.0.0.1") ||
    connectionString.includes("sslmode=disable")
  );
};

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  ...(isLocalDatabase(env.DATABASE_URL)
    ? {}
    : { ssl: { rejectUnauthorized: false } }),
});

pool.on("error", (err) => {
  console.error("Unexpected PostgreSQL pool error:", err);
});

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'attendee' CHECK (role IN ('attendee', 'organizer')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (LOWER(email))`,
  `CREATE TABLE IF NOT EXISTS events (
    id SERIAL PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    category VARCHAR(100) NOT NULL,
    date TIMESTAMPTZ NOT NULL,
    location VARCHAR(255) NOT NULL,
    total_seats INTEGER NOT NULL CHECK (total_seats > 0),
    available_seats INTEGER NOT NULL CHECK (available_seats >= 0 AND available_seats <= total_seats),
    price NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
    organizer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_events_created_at ON events (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_events_organizer_id ON events (organizer_id)`,
  `CREATE TABLE IF NOT EXISTS bookings (
    id SERIAL PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    attendee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tickets_booked INTEGER NOT NULL CHECK (tickets_booked > 0),
    total_price NUMERIC(10, 2) NOT NULL CHECK (total_price >= 0),
    status VARCHAR(20) NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_bookings_attendee_id ON bookings (attendee_id)`,
  `CREATE INDEX IF NOT EXISTS idx_bookings_event_id ON bookings (event_id)`,
];

/** Initializes database tables and constraints idempotently. */
export async function initDB(): Promise<void> {
  for (const statement of SCHEMA_STATEMENTS) {
    await pool.query(statement);
  }
}

let readyPromise: Promise<void> | null = null;

/** Ensures required tables exist once per process lifecycle, avoiding redundant DDL. */
export async function ensureDbReady(): Promise<void> {
  if (!readyPromise) {
    readyPromise = (async () => {
      const check = await pool.query<{
        users_tbl: string | null;
        events_tbl: string | null;
        bookings_tbl: string | null;
      }>(
        `SELECT
          to_regclass('public.users') AS users_tbl,
          to_regclass('public.events') AS events_tbl,
          to_regclass('public.bookings') AS bookings_tbl`,
      );
      const row = check.rows[0];
      if (!row?.users_tbl || !row?.events_tbl || !row?.bookings_tbl) {
        await initDB();
      }
    })().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

/** Runs a callback inside an explicit PostgreSQL transaction. */
export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
