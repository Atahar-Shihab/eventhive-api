import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { ensureDbReady } from "./config/db";
import { errorHandler, notFoundHandler } from "./middleware/error.middleware";
import { authRoutes } from "./modules/auth/auth.route";
import { bookingRoutes } from "./modules/booking/booking.route";
import { eventRoutes } from "./modules/event/event.route";

const app = express();

app.use(cors());
app.use(express.json());

const requireDbReady = async (
  _req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  await ensureDbReady();
  next();
};

app.get("/", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "EventHive API is running",
    data: null,
  });
});

app.use("/api/v1/auth", requireDbReady, authRoutes);
app.use("/api/v1/events", requireDbReady, eventRoutes);
app.use("/api/v1/bookings", requireDbReady, bookingRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
