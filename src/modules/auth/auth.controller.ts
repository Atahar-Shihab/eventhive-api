import type { Request, Response } from "express";
import { sendResponse } from "../../utils/sendResponse";
import * as authService from "./auth.service";
import type { LoginInput, SignupInput } from "./auth.types";

/** Handles `POST /api/v1/auth/signup`. */
export async function signup(req: Request, res: Response): Promise<void> {
  const user = await authService.signup(req.body as SignupInput);
  sendResponse(res, 201, "User registered successfully", user);
}

/** Handles `POST /api/v1/auth/login`. */
export async function login(req: Request, res: Response): Promise<void> {
  const result = await authService.login(req.body as LoginInput);
  sendResponse(res, 200, "Login successful", result);
}
