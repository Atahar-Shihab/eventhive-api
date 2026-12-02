import type { Request, Response } from "express";
import { parsePositiveIntId } from "../../utils/parseId";
import { sendResponse } from "../../utils/sendResponse";
import * as eventService from "./event.service";
import type { CreateEventInput, UpdateEventInput } from "./event.types";

/** Handles `POST /api/v1/events`. */
export async function createEvent(req: Request, res: Response): Promise<void> {
  const event = await eventService.createEvent(
    req.user!.id,
    req.body as CreateEventInput,
  );
  sendResponse(res, 201, "Event created successfully", event);
}

/** Handles `GET /api/v1/events`. */
export async function getAllEvents(req: Request, res: Response): Promise<void> {
  const rawSearch = req.query.search;
  const search = typeof rawSearch === "string" ? rawSearch : undefined;
  const events = await eventService.getAllEvents(search);
  sendResponse(res, 200, "Events retrieved successfully", events);
}

/** Handles `GET /api/v1/events/:id`. */
export async function getEventById(req: Request, res: Response): Promise<void> {
  const eventId = parsePositiveIntId(req.params.id);
  const event = await eventService.getEventById(eventId);
  sendResponse(res, 200, "Event retrieved successfully", event);
}

/** Handles `PATCH /api/v1/events/:id`. */
export async function updateEvent(req: Request, res: Response): Promise<void> {
  const eventId = parsePositiveIntId(req.params.id);
  const updated = await eventService.updateEvent(
    eventId,
    req.user!.id,
    req.body as UpdateEventInput,
  );
  sendResponse(res, 200, "Event updated successfully", updated);
}

/** Handles `DELETE /api/v1/events/:id`. */
export async function deleteEvent(req: Request, res: Response): Promise<void> {
  const eventId = parsePositiveIntId(req.params.id);
  await eventService.deleteEvent(eventId, req.user!.id);
  sendResponse(res, 200, "Event deleted successfully", null);
}
