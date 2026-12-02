import { pool } from "../../config/db";
import type { UserRole } from "../../types/express";
import type { PublicUser, UserRecord } from "./auth.types";

/** Finds a user record (including hashed password for verification) by email case-insensitively. */
export async function findUserByEmail(email: string): Promise<UserRecord | null> {
  const result = await pool.query<UserRecord>(
    `SELECT id, name, email, password, role, created_at, updated_at
     FROM users
     WHERE LOWER(email) = LOWER($1)`,
    [email],
  );
  return result.rows[0] ?? null;
}

/** Inserts a new user account and returns its public fields without the password hash. */
export async function createUser(data: {
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
}): Promise<PublicUser> {
  const result = await pool.query<PublicUser>(
    `INSERT INTO users (name, email, password, role)
     VALUES ($1, $2, $3, $4)
     RETURNING id, name, email, role, created_at, updated_at`,
    [data.name, data.email, data.passwordHash, data.role],
  );
  return result.rows[0];
}
