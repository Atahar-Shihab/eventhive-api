import { AppError } from "./AppError";

const MAX_PG_INT = 2147483647;

/** Parses and validates a positive 32-bit integer route parameter ID. */
export function parsePositiveIntId(
  rawId: string | string[] | undefined,
  field = "id",
): number {
  if (typeof rawId !== "string" || !/^\d+$/.test(rawId)) {
    throw new AppError(400, "Invalid ID parameter", [
      { field, message: "ID must be a positive integer" },
    ]);
  }

  const parsed = Number(rawId);
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > MAX_PG_INT) {
    throw new AppError(400, "Invalid ID parameter", [
      { field, message: "ID must be a valid positive integer" },
    ]);
  }

  return parsed;
}
