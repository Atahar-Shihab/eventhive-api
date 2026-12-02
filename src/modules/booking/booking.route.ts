import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware";
import { validateBody } from "../../middleware/validate.middleware";
import * as bookingController from "./booking.controller";
import { createBookingSchema } from "./booking.validation";

const router = Router();

router.post(
  "/",
  authenticate,
  validateBody(createBookingSchema),
  bookingController.createBooking,
);
router.get("/", authenticate, bookingController.getUserBookings);
router.patch("/:id/cancel", authenticate, bookingController.cancelBooking);

export const bookingRoutes = router;
