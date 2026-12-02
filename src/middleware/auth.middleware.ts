import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import type { UserRole } from "../types/express";
import { AppError } from "../utils/AppError";

interface JwtPayloadShape {
  id: unknown;
  role: unknown;
}

const isValidRole = (role: unknown): role is UserRole =>
  role === "attendee" || role === "organizer";

/** Extracts a JWT token from either `Bearer <token>` or raw `<token>` Authorization headers. */
export function extractAuthToken(authHeader: unknown): string | null {
  if (typeof authHeader !== "string") {
    return null;
  }

  const trimmed = authHeader.trim();
  if (!trimmed) {
    return null;
  }

  const bearerMatch = /^Bearer\s+(\S+)$/i.exec(trimmed);
  if (bearerMatch?.[1]) {
    return bearerMatch[1];
  }

  if (/^Bearer\b/i.test(trimmed) || /\s/.test(trimmed)) {
    return null;
  }

  return trimmed;
}

/** Verifies the JWT token and attaches the decoded user payload to `req.user`. */
export function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const token = extractAuthToken(req.headers.authorization);
  if (!token) {
    next(new AppError(401, "Unauthorized: Missing or invalid token"));
    return;
  }

  try {
    const decoded = jwt.verify(token, env.JWT_SECRET) as JwtPayloadShape;
    if (
      typeof decoded !== "object" ||
      decoded === null ||
      typeof decoded.id !== "number" ||
      !Number.isInteger(decoded.id) ||
      !isValidRole(decoded.role)
    ) {
      next(new AppError(401, "Unauthorized: Invalid token payload"));
      return;
    }

    req.user = { id: decoded.id, role: decoded.role };
    next();
  } catch {
    next(new AppError(401, "Unauthorized: Invalid or expired token"));
  }
}

/** Restricts route access to users whose role is included in `allowedRoles`. */
export function authorize(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, "Unauthorized"));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(
        new AppError(
          403,
          "Forbidden: You do not have permission to perform this action",
        ),
      );
      return;
    }

    next();
  };
}
