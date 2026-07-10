import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import RedisStore from "rate-limit-redis";
import { getRedisClient } from "@/infra/redis";
import { asyncHandler } from "@/shared/utils/asyncHandler";
import { errorResponse } from "@/shared/utils/apiResponse";
import { validateRequest } from "@/shared/middlewares/validateRequest";
import { authenticate } from "@/shared/middlewares/authenticate";
import {
  registerSchema,
  loginSchema,
  refreshSchema,
  logoutSchema,
} from "./auth.schema";
import * as authController from "./auth.controller";

const router = Router();

// ---------------------------------------------------------------------------
// Login rate limiter: 5 attempts per IP per 15 minutes
// Uses Redis store so it works across multiple server instances.
// ---------------------------------------------------------------------------
const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  store: new RedisStore({
    // ioredis `.call()` returns Promise<unknown>; cast to the shape
    // rate-limit-redis expects (boolean | number | string | array thereof).
    sendCommand: (...args: string[]) =>
      getRedisClient().call(args[0]!, ...args.slice(1)) as Promise<
        boolean | number | string | (boolean | number | string)[]
      >,
    prefix: "rl:login:",
  }),
  handler: (_req, res) => {
    errorResponse(
      res,
      "Too many login attempts. Please try again after 15 minutes.",
      429,
    );
  },
  keyGenerator: (req) => {
    return req.ip ?? req.socket.remoteAddress ?? "unknown";
  },
});

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

/**
 * POST /api/v1/auth/register
 * Public – Create company + admin user, return tokens.
 */
router.post(
  "/register",
  validateRequest(registerSchema),
  asyncHandler(authController.register),
);

/**
 * POST /api/v1/auth/login
 * Public – Rate limited. Authenticate and return tokens.
 */
router.post(
  "/login",
  loginRateLimiter,
  validateRequest(loginSchema),
  asyncHandler(authController.login),
);

/**
 * POST /api/v1/auth/refresh
 * Public – Rotate refresh token and issue new access token.
 */
router.post(
  "/refresh",
  validateRequest(refreshSchema),
  asyncHandler(authController.refresh),
);

/**
 * POST /api/v1/auth/logout
 * Public – Blacklist the refresh token.
 */
router.post(
  "/logout",
  validateRequest(logoutSchema),
  asyncHandler(authController.logout),
);

/**
 * GET /api/v1/auth/me
 * Protected – Return authenticated user's profile.
 */
router.get("/me", authenticate, asyncHandler(authController.me));

export default router;
