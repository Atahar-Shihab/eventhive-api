import { withTransaction } from "../../config/db";
import { AppError } from "../../utils/AppError";
import * as eventRepository from "./event.repository";
import type {
  CreateEventInput,
  EventRecord,
  EventWithOrganizer,
  UpdateEventInput,
} from "./event.types";

/** Creates a new event owned by the authenticated organizer. */
export async function createEvent(
  organizerId: number,
  input: CreateEventInput,
): Promise<EventRecord> {
  return eventRepository.insertEvent(organizerId, input);
}

/** Lists all events or filters by case-insensitive partial match on title/description. */
export async function getAllEvents(search?: string): Promise<EventRecord[]> {
  const normalizedSearch = search?.trim() || undefined;
  return eventRepository.findAllEvents(normalizedSearch);
}

/** Retrieves a single event and its organizer details by ID. */
export async function getEventById(id: number): Promise<EventWithOrganizer> {
  const event = await eventRepository.findEventByIdWithOrganizer(id);
  if (!event) {
    throw new AppError(404, "Event not found");
  }
  return event;
}

/** Partially updates an organizer's own event and recalculates available seats if total_seats changed. */
export async function updateEvent(
  eventId: number,
  userId: number,
  input: UpdateEventInput,
): Promise<EventRecord> {
  return withTransaction(async (client) => {
    const existing = await eventRepository.findEventForUpdate(client, eventId);
    if (!existing) {
      throw new AppError(404, "Event not found");
    }

    if (existing.organizer_id !== userId) {
      throw new AppError(403, "Forbidden: You can only update your own events");
    }

    const updates: Record<string, string | number> = {};
    if (input.title !== undefined) updates.title = input.title;
    if (input.description !== undefined) updates.description = input.description;
    if (input.category !== undefined) updates.category = input.category;
    if (input.date !== undefined) updates.date = new Date(input.date).toISOString();
    if (input.location !== undefined) updates.location = input.location;
    if (input.price !== undefined) updates.price = input.price.toFixed(2);

    if (input.total_seats !== undefined) {
      const soldTickets = await eventRepository.getConfirmedTicketsSold(
        client,
        eventId,
      );
      const recalculatedAvailable = input.total_seats - soldTickets;
      if (recalculatedAvailable < 0) {
        throw new AppError(
          400,
          "New total_seats cannot be lower than tickets already sold",
        );
      }
      updates.total_seats = input.total_seats;
      updates.available_seats = recalculatedAvailable;
    }

    return eventRepository.updateEventFields(client, eventId, updates);
  });
}

/** Deletes an organizer's own event if it has no confirmed bookings. */
export async function deleteEvent(
  eventId: number,
  userId: number,
): Promise<void> {
  await withTransaction(async (client) => {
    const existing = await eventRepository.findEventForUpdate(client, eventId);
    if (!existing) {
      throw new AppError(404, "Event not found");
    }

    if (existing.organizer_id !== userId) {
      throw new AppError(403, "Forbidden: You can only delete your own events");
    }

    const hasConfirmed = await eventRepository.hasConfirmedBookings(
      client,
      eventId,
    );
    if (hasConfirmed) {
      throw new AppError(
        400,
        "Cannot delete event with active confirmed bookings",
      );
    }

    await eventRepository.deleteEventById(client, eventId);
  });
}
