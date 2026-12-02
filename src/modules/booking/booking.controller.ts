import type { Request, Response } from "express";
import { parsePositiveIntId } from "../../utils/parseId";
import { sendResponse } from "../../utils/sendResponse";
import * as bookingService from "./booking.service";
import type { CreateBookingInput } from "./booking.types";

/** Handles `POST /api/v1/bookings`. */
export async function createBooking(req: Request, res: Response): Promise<void> {
  const booking = await bookingService.createBooking(
    req.user!.id,
    req.body as CreateBookingInput,
  );
  sendResponse(res, 201, "Tickets booked successfully", booking);
}

/** Handles `GET /api/v1/bookings`. */
export async function getUserBookings(
  req: Request,
  res: Response,
): Promise<void> {
  const bookings = await bookingService.getUserBookings(req.user!.id);
  sendResponse(res, 200, "Bookings retrieved successfully", bookings);
}

/** Handles `PATCH /api/v1/bookings/:id/cancel`. */
export async function cancelBooking(req: Request, res: Response): Promise<void> {
  const bookingId = parsePositiveIntId(req.params.id);
  const booking = await bookingService.cancelBooking(bookingId, req.user!.id);
  sendResponse(res, 200, "Booking cancelled successfully", booking);
}
