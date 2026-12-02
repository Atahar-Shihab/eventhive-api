import type { Response } from "express";

/** Sends a standardized EventHive JSON success response. */
export function sendResponse<T>(
  res: Response,
  statusCode: number,
  message: string,
  data: T,
): void {
  res.status(statusCode).json({
    success: true,
    message,
    data,
  });
}
