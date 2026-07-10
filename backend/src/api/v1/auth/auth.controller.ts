import type { Request, Response } from "express";
import { successResponse } from "@/shared/utils/apiResponse";
import * as authService from "./auth.service";
import type { RegisterInput, LoginInput, RefreshInput, LogoutInput } from "./auth.schema";

/**
 * POST /api/v1/auth/register
 * Create a new company and admin user. Returns tokens.
 */
export async function register(req: Request, res: Response): Promise<void> {
  const input = req.body as RegisterInput;
  const { user, tokens } = await authService.register(input);

  successResponse(
    res,
    { user, ...tokens },
    "Company registered successfully",
    201,
  );
}

/**
 * POST /api/v1/auth/login
 * Authenticate user by email + password. Returns tokens.
 */
export async function login(req: Request, res: Response): Promise<void> {
  const input = req.body as LoginInput;
  const { user, tokens } = await authService.login(input);

  successResponse(res, { user, ...tokens }, "Login successful");
}

/**
 * POST /api/v1/auth/refresh
 * Rotate refresh token and issue new access token.
 */
export async function refresh(req: Request, res: Response): Promise<void> {
  const { refreshToken } = req.body as RefreshInput;
  const tokens = await authService.refreshTokens(refreshToken);

  successResponse(res, tokens, "Tokens refreshed successfully");
}

/**
 * POST /api/v1/auth/logout
 * Blacklist the provided refresh token.
 */
export async function logout(req: Request, res: Response): Promise<void> {
  const { refreshToken } = req.body as LogoutInput;
  await authService.logout(refreshToken);

  successResponse(res, null, "Logged out successfully");
}

/**
 * GET /api/v1/auth/me
 * Return the currently authenticated user's profile.
 */
export async function me(req: Request, res: Response): Promise<void> {
  const { userId, companyId } = req.user!;
  const user = await authService.getMe(userId, companyId);

  successResponse(res, { user }, "User profile retrieved");
}
