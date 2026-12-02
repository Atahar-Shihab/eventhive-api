import type { PoolClient } from "pg";
import { pool } from "../../config/db";
import type {
  CreateEventInput,
  EventRecord,
  EventWithOrganizer,
} from "./event.types";

const EVENT_COLUMNS = `id, title, description, category, date, location, total_seats, available_seats, price, organizer_id, created_at, updated_at`;

const UPDATABLE_COLUMNS = [
  "title",
  "description",
  "category",
  "date",
  "location",
  "total_seats",
  "available_seats",
  "price",
] as const;

type UpdatableColumn = (typeof UPDATABLE_COLUMNS)[number];

interface EventWithOrganizerRow extends EventRecord {
  org_id: number;
  org_name: string;
  org_email: string;
}

const escapeLikePattern = (value: string): string =>
  value.replace(/[\\%_]/g, (char) => `\\${char}`);

/** Inserts a new event with `available_seats` initialized to `total_seats`. */
export async function insertEvent(
  organizerId: number,
  input: CreateEventInput,
): Promise<EventRecord> {
  const result = await pool.query<EventRecord>(
    `INSERT INTO events (
      title, description, category, date, location, total_seats, available_seats, price, organizer_id
    )
    VALUES ($1, $2, $3, $4, $5, $6, $6, $7, $8)
    RETURNING ${EVENT_COLUMNS}`,
    [
      input.title,
      input.description,
      input.category,
      new Date(input.date).toISOString(),
      input.location,
      input.total_seats,
      input.price.toFixed(2),
      organizerId,
    ],
  );
  return result.rows[0];
}

/** Retrieves all events (optionally filtered by title/description search), newest first. */
export async function findAllEvents(search?: string): Promise<EventRecord[]> {
  if (search) {
    const pattern = `%${escapeLikePattern(search)}%`;
    const result = await pool.query<EventRecord>(
      `SELECT ${EVENT_COLUMNS}
       FROM events
       WHERE title ILIKE $1 ESCAPE '\\' OR description ILIKE $1 ESCAPE '\\'
       ORDER BY created_at DESC, id DESC`,
      [pattern],
    );
    return result.rows;
  }

  const result = await pool.query<EventRecord>(
    `SELECT ${EVENT_COLUMNS}
     FROM events
     ORDER BY created_at DESC, id DESC`,
  );
  return result.rows;
}

/** Retrieves a single event joined with its organizer's public summary. */
export async function findEventByIdWithOrganizer(
  id: number,
): Promise<EventWithOrganizer | null> {
  const result = await pool.query<EventWithOrganizerRow>(
    `SELECT
       e.id, e.title, e.description, e.category, e.date, e.location,
       e.total_seats, e.available_seats, e.price, e.organizer_id,
       e.created_at, e.updated_at,
       u.id AS org_id, u.name AS org_name, u.email AS org_email
     FROM events e
     INNER JOIN users u ON u.id = e.organizer_id
     WHERE e.id = $1`,
    [id],
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    date: row.date,
    location: row.location,
    total_seats: row.total_seats,
    available_seats: row.available_seats,
    price: row.price,
    organizer_id: row.organizer_id,
    organizer: {
      id: row.org_id,
      name: row.org_name,
      email: row.org_email,
    },
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/** Locks and fetches an event row inside an active transaction. */
export async function findEventForUpdate(
  client: PoolClient,
  id: number,
): Promise<EventRecord | null> {
  const result = await client.query<EventRecord>(
    `SELECT ${EVENT_COLUMNS}
     FROM events
     WHERE id = $1
     FOR UPDATE`,
    [id],
  );
  return result.rows[0] ?? null;
}

/** Returns total confirmed tickets already sold for an event. */
export async function getConfirmedTicketsSold(
  client: PoolClient,
  eventId: number,
): Promise<number> {
  const result = await client.query<{ sold: number }>(
    `SELECT COALESCE(SUM(tickets_booked), 0)::int AS sold
     FROM bookings
     WHERE event_id = $1 AND status = 'confirmed'`,
    [eventId],
  );
  return result.rows[0]?.sold ?? 0;
}

/** Checks whether an event currently has any confirmed bookings. */
export async function hasConfirmedBookings(
  client: PoolClient,
  eventId: number,
): Promise<boolean> {
  const result = await client.query<{ has_confirmed: boolean }>(
    `SELECT EXISTS(
       SELECT 1 FROM bookings WHERE event_id = $1 AND status = 'confirmed'
     ) AS has_confirmed`,
    [eventId],
  );
  return Boolean(result.rows[0]?.has_confirmed);
}

/** Dynamically updates only provided whitelisted columns with parameterized placeholders. */
export async function updateEventFields(
  client: PoolClient,
  id: number,
  updates: Partial<Record<UpdatableColumn, string | number>>,
): Promise<EventRecord> {
  const setClauses: string[] = [];
  const values: Array<string | number> = [];

  for (const column of UPDATABLE_COLUMNS) {
    const val = updates[column];
    if (val !== undefined) {
      values.push(val);
      setClauses.push(`${column} = $${values.length}`);
    }
  }

  values.push(id);
  const idParamIndex = values.length;

  const result = await client.query<EventRecord>(
    `UPDATE events
     SET ${setClauses.join(", ")}, updated_at = NOW()
     WHERE id = $${idParamIndex}
     RETURNING ${EVENT_COLUMNS}`,
    values,
  );
  return result.rows[0];
}

/** Deletes an event by ID (cascading to any remaining cancelled bookings). */
export async function deleteEventById(
  client: PoolClient,
  id: number,
): Promise<void> {
  await client.query(`DELETE FROM events WHERE id = $1`, [id]);
}
