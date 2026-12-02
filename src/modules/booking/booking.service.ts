import { withTransaction } from "../../config/db";
import { AppError } from "../../utils/AppError";
import { findEventForUpdate } from "../event/event.repository";
import * as bookingRepository from "./booking.repository";
import type {
  BookingRecord,
  CreateBookingInput,
  UserBookingListItem,
} from "./booking.types";

/** Books tickets for an event atomically while validating ownership, date, and seat availability. */
export async function createBooking(
  userId: number,
  input: CreateBookingInput,
): Promise<BookingRecord> {
  return withTransaction(async (client) => {
    const event = await findEventForUpdate(client, input.event_id);
    if (!event) {
      throw new AppError(404, "Event not found");
    }

    if (event.organizer_id === userId) {
      throw new AppError(
        403,
        "Forbidden: Organizers cannot book tickets for their own events",
      );
    }

    if (new Date(event.date).getTime() <= Date.now()) {
      throw new AppError(
        400,
        "Cannot book tickets for an event that has already passed",
      );
    }

    if (event.available_seats < input.tickets_booked) {
      throw new AppError(400, "Insufficient available seats for this event");
    }

    // Compute exact decimal currency amount via integer cents to avoid float drift.
    const priceInCents = Math.round(Number(event.price) * 100);
    const totalPrice = ((priceInCents * input.tickets_booked) / 100).toFixed(2);

    await bookingRepository.decrementEventSeats(
      client,
      event.id,
      input.tickets_booked,
    );

    return bookingRepository.insertBooking(client, {
      eventId: event.id,
      attendeeId: userId,
      ticketsBooked: input.tickets_booked,
      totalPrice,
    });
  });
}

/** Retrieves all bookings for the authenticated user, newest first. */
export async function getUserBookings(
  userId: number,
): Promise<UserBookingListItem[]> {
  return bookingRepository.findBookingsByAttendeeId(userId);
}

/** Cancels a user's confirmed booking before the event starts and restores seats. */
export async function cancelBooking(
  bookingId: number,
  userId: number,
): Promise<BookingRecord> {
  return withTransaction(async (client) => {
    const booking = await bookingRepository.findBookingWithEventForUpdate(
      client,
      bookingId,
    );
    if (!booking) {
      throw new AppError(404, "Booking not found");
    }

    if (booking.attendee_id !== userId) {
      throw new AppError(
        403,
        "Forbidden: You can only cancel your own bookings",
      );
    }

    if (booking.status === "cancelled") {
      throw new AppError(409, "Booking is already cancelled");
    }

    if (new Date(booking.event_date).getTime() <= Date.now()) {
      throw new AppError(
        400,
        "Cannot cancel booking after the event has started",
      );
    }

    const cancelled = await bookingRepository.markBookingCancelled(
      client,
      bookingId,
    );

    await bookingRepository.incrementEventSeats(
      client,
      booking.event_id,
      booking.tickets_booked,
    );

    return cancelled;
  });
}
