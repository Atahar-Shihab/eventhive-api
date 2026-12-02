import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { env } from "../../config/env";
import { AppError } from "../../utils/AppError";
import * as authRepository from "./auth.repository";
import type {
  LoginInput,
  LoginResponseData,
  PublicUser,
  SignupInput,
} from "./auth.types";

const SALT_ROUNDS = 10;

/** Registers a new user account with a bcrypt-hashed password. */
export async function signup(input: SignupInput): Promise<PublicUser> {
  const existing = await authRepository.findUserByEmail(input.email);
  if (existing) {
    throw new AppError(409, "Email already registered");
  }

  const passwordHash = await bcrypt.hash(input.password, SALT_ROUNDS);

  try {
    return await authRepository.createUser({
      name: input.name,
      email: input.email,
      passwordHash,
      role: input.role,
    });
  } catch (error) {
    if ((error as { code?: string } | null)?.code === "23505") {
      throw new AppError(409, "Email already registered");
    }
    throw error;
  }
}

/** Authenticates user credentials and issues a signed JWT access token. */
export async function login(input: LoginInput): Promise<LoginResponseData> {
  const user = await authRepository.findUserByEmail(input.email);
  if (!user) {
    throw new AppError(401, "Invalid email or password");
  }

  const isPasswordMatch = await bcrypt.compare(input.password, user.password);
  if (!isPasswordMatch) {
    throw new AppError(401, "Invalid email or password");
  }

  const token = jwt.sign({ id: user.id, role: user.role }, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions["expiresIn"],
  });

  return {
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    },
  };
}
