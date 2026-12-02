import type { PoolClient } from "pg";
import { pool } from "../../config/db";
import type {
  BookingRecord,
  BookingWithEventDate,
  UserBookingListItem,
} from "./booking.types";

interface UserBookingRow {
  id: number;
  tickets_booked: number;
  total_price: string;
  status: "confirmed" | "cancelled";
  created_at: Date;
  event_id: number;
  event_title: string;
  event_date: Date;
  event_location: string;
}

/** Decrements `available_seats` and refreshes `updated_at` on an event. */
export async function decrementEventSeats(
  client: PoolClient,
  eventId: number,
  quantity: number,
): Promise<void> {
  await client.query(
    `UPDATE events
     SET available_seats = available_seats - $1, updated_at = NOW()
     WHERE id = $2`,
    [quantity, eventId],
  );
}

/** Restores `available_seats` and refreshes `updated_at` on an event. */
export async function incrementEventSeats(
  client: PoolClient,
  eventId: number,
  quantity: number,
): Promise<void> {
  await client.query(
    `UPDATE events
     SET available_seats = available_seats + $1, updated_at = NOW()
     WHERE id = $2`,
    [quantity, eventId],
  );
}

/** Inserts a confirmed booking record inside an active transaction. */
export async function insertBooking(
  client: PoolClient,
  data: {
    eventId: number;
    attendeeId: number;
    ticketsBooked: number;
    totalPrice: string;
  },
): Promise<BookingRecord> {
  const result = await client.query<BookingRecord>(
    `INSERT INTO bookings (event_id, attendee_id, tickets_booked, total_price, status)
     VALUES ($1, $2, $3, $4, 'confirmed')
     RETURNING id, event_id, attendee_id, tickets_booked, total_price, status, created_at, updated_at`,
    [data.eventId, data.attendeeId, data.ticketsBooked, data.totalPrice],
  );
  return result.rows[0];
}

/** Retrieves all bookings belonging to an authenticated user, newest first. */
export async function findBookingsByAttendeeId(
  attendeeId: number,
): Promise<UserBookingListItem[]> {
  const result = await pool.query<UserBookingRow>(
    `SELECT
       b.id,
       b.tickets_booked,
       b.total_price,
       b.status,
       b.created_at,
       e.id AS event_id,
       e.title AS event_title,
       e.date AS event_date,
       e.location AS event_location
     FROM bookings b
     INNER JOIN events e ON e.id = b.event_id
     WHERE b.attendee_id = $1
     ORDER BY b.created_at DESC, b.id DESC`,
    [attendeeId],
  );

  return result.rows.map((row) => ({
    id: row.id,
    event: {
      id: row.event_id,
      title: row.event_title,
      date: row.event_date,
      location: row.event_location,
    },
    tickets_booked: row.tickets_booked,
    total_price: row.total_price,
    status: row.status,
    created_at: row.created_at,
  }));
}

/** Locks and retrieves a booking joined with its event's scheduled date. */
export async function findBookingWithEventForUpdate(
  client: PoolClient,
  bookingId: number,
): Promise<BookingWithEventDate | null> {
  const result = await client.query<BookingWithEventDate>(
    `SELECT
       b.id, b.event_id, b.attendee_id, b.tickets_booked, b.total_price, b.status,
       b.created_at, b.updated_at,
       e.date AS event_date
     FROM bookings b
     INNER JOIN events e ON e.id = b.event_id
     WHERE b.id = $1
     FOR UPDATE OF b`,
    [bookingId],
  );
  return result.rows[0] ?? null;
}

/** Updates a booking's status to `cancelled` and refreshes `updated_at`. */
export async function markBookingCancelled(
  client: PoolClient,
  bookingId: number,
): Promise<BookingRecord> {
  const result = await client.query<BookingRecord>(
    `UPDATE bookings
     SET status = 'cancelled', updated_at = NOW()
     WHERE id = $1
     RETURNING id, event_id, attendee_id, tickets_booked, total_price, status, created_at, updated_at`,
    [bookingId],
  );
  return result.rows[0];
}
