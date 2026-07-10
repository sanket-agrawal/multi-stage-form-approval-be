import express from "express";
import crypto from "crypto";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import morgan from "morgan";
import { rateLimit } from "express-rate-limit";

import { morganStream, logger } from "@/shared/utils/logger";
import { errorResponse } from "@/shared/utils/apiResponse";
import { invalidJson, errorHandler } from "@/shared/middlewares";
import v1Router from "@/api/v1";

// ---------------------------------------------------------------------------
// Create Express app
// ---------------------------------------------------------------------------
export function createApp() {
  const app = express();

  // ------- Security -------
  app.use(helmet());
  app.use(
    cors({
      origin: process.env["CORS_ORIGINS"]?.split(",") ?? ["http://localhost:3000"],
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    }),
  );

  // ------- Rate Limiting -------
  app.use(
    rateLimit({
      windowMs: parseInt(process.env["RATE_LIMIT_WINDOW_MS"] ?? String(15 * 60 * 1000), 10),
      max: parseInt(process.env["RATE_LIMIT_MAX"] ?? "100", 10),
      standardHeaders: true,
      legacyHeaders: false,
      handler: (_req, res) => {
        errorResponse(res, "Too many requests, please try again later", 429);
      },
    }),
  );

  // ------- Body Parsing -------
  app.use(
    express.json({
      limit: "10mb",
      verify: (req, _res, buf) => {
        // Preserve raw body for webhook signature verification
        if (req.url?.includes("/webhook")) {
          (req as unknown as Express.Request).rawBody = buf;
        }
      },
    }),
  );
  app.use(express.urlencoded({ extended: true, limit: "10mb" }));

  // ------- Invalid JSON handler (must be after body parsers) -------
  app.use(invalidJson);

  // ------- Compression -------
  app.use(compression());

  // ------- HTTP Logging (Morgan → Winston) -------
  const morganFormat = process.env["NODE_ENV"] === "production" ? "combined" : "dev";
  app.use(morgan(morganFormat, { stream: morganStream }));

  // ------- Request ID (via header or generated) -------
  app.use((req, _res, next) => {
    const requestId =
      (req.headers["x-request-id"] as string) ?? crypto.randomUUID();
    req.headers["x-request-id"] = requestId;
    next();
  });

  // ------- API Routes -------
  app.use("/api/v1", v1Router);

  // ------- 404 Catch-all -------
  app.use((_req, res) => {
    errorResponse(res, "Route not found", 404);
  });

  // ------- Global Error Handler (MUST be last) -------
  app.use(errorHandler);

  logger.info("Express app initialized");

  return app;
}
