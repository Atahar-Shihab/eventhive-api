import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { AppError, type ErrorDetail } from "../utils/AppError";

interface PgErrorLike {
  code?: string;
}

const isJsonSyntaxError = (err: unknown): boolean =>
  err instanceof SyntaxError &&
  "status" in err &&
  (err as { status?: unknown }).status === 400;

/** Handles unmatched routes with a standardized 404 JSON payload. */
export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    message: "Route not found",
  });
}

/** Centralized 4-parameter Express error-handling middleware. */
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    const payload: {
      success: false;
      message: string;
      errors?: ErrorDetail[];
    } = {
      success: false,
      message: err.message,
    };
    if (err.errors && err.errors.length > 0) {
      payload.errors = err.errors;
    }
    res.status(err.statusCode).json(payload);
    return;
  }

  if (err instanceof ZodError) {
    const errors = err.issues.map((issue) => ({
      field: issue.path.length > 0 ? issue.path.join(".") : "body",
      message: issue.message,
    }));
    res.status(400).json({
      success: false,
      message: "Validation Error",
      errors,
    });
    return;
  }

  if (isJsonSyntaxError(err)) {
    res.status(400).json({
      success: false,
      message: "Invalid JSON payload",
    });
    return;
  }

  const pgCode = (err as PgErrorLike | null)?.code;
  if (pgCode === "23505") {
    res.status(409).json({
      success: false,
      message: "Resource already exists",
    });
    return;
  }

  if (pgCode === "23503" || pgCode === "23514" || pgCode === "22P02" || pgCode === "22003") {
    res.status(400).json({
      success: false,
      message: "Invalid request data",
    });
    return;
  }

  if (process.env.NODE_ENV !== "test") {
    console.error("Unhandled error:", err);
  }

  res.status(500).json({
    success: false,
    message: "Internal Server Error",
  });
}
