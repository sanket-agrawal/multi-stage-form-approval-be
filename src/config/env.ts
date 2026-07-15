import { z } from "zod";
import { logger } from "@/shared/utils/logger";

/**
 * Base environment variables required in ALL environments.
 */
const baseEnvSchema = z.object({
  // App
  APP_NAME: z.string().default("FormFlow"),

  // Server
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  HOST: z.string().default("0.0.0.0"),

  // Database
  DATABASE_URL: z.string().url("DATABASE_URL must be a valid connection string"),

  // Redis
  REDIS_HOST: z.string().default("localhost"),
  REDIS_PORT: z.coerce.number().int().positive().default(6379),
  REDIS_PASSWORD: z.string().optional(),

  // JWT
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  JWT_EXPIRES_IN: z.string().default("15m"),
  JWT_REFRESH_SECRET: z.string().min(32, "JWT_REFRESH_SECRET must be at least 32 characters"),
  JWT_REFRESH_EXPIRES_IN: z.string().default("7d"),

  // CORS
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3000")
    .transform((val) => val.split(",")),

  // Logging
  LOG_LEVEL: z.enum(["error", "warn", "info", "http", "debug"]).default("info"),

  // Rate Limiting
  RATE_LIMIT_WINDOW_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 60 * 1000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),

  // Email defaults
  RESEND_FROM_EMAIL: z.string().email().default("noreply@example.com"),

  // Frontend
  FRONTEND_URL: z.string().url().default("http://localhost:3000"),
});

/**
 * Additional env vars required ONLY in production.
 */
const prodEnvSchema = baseEnvSchema.extend({
  // Email (required in prod)
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().positive(),
  SMTP_USER: z.string().min(1),
  SMTP_PASSWORD: z.string().min(1),
  SMTP_FROM: z.string().email(),

  // Storage (required in prod)
  S3_BUCKET: z.string().min(1),
  S3_REGION: z.string().min(1),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
  S3_ENDPOINT: z.string().url().optional(),
  S3_PUBLIC_URL: z.string().url().optional(),

  // Razorpay (required in prod)
  RAZORPAY_KEY_ID: z.string().min(1),
  RAZORPAY_KEY_SECRET: z.string().min(1),
  RAZORPAY_WEBHOOK_SECRET: z.string().min(1),
  RAZORPAY_PLAN_ID: z.string().min(1),

  // Resend (required in prod)
  RESEND_API_KEY: z.string().min(1, "RESEND_API_KEY is required"),
});

/**
 * Dev environment allows optional email, storage, razorpay vars.
 */
const devEnvSchema = baseEnvSchema.extend({
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().email().optional(),

  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),
  S3_ENDPOINT: z.string().url().optional(),
  S3_PUBLIC_URL: z.string().url().optional(),

  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  RAZORPAY_PLAN_ID: z.string().optional(),
});

type Env = z.infer<typeof prodEnvSchema>;

function validateEnv(): Env {
  const isProd = process.env["NODE_ENV"] === "production";
  const schema = isProd ? prodEnvSchema : devEnvSchema;

  const result = schema.safeParse(process.env);

  if (!result.success) {
    const missingKeys = result.error.issues.map((issue) => {
      const path = issue.path.join(".");
      return `  ✗ ${path}: ${issue.message}`;
    });

    logger.error("❌ Environment validation failed:");
    missingKeys.forEach((key) => logger.error(key));
    logger.error(
      `\n${missingKeys.length} environment variable(s) are missing or invalid. Shutting down.\n`,
    );

    process.exit(1);
  }

  return result.data as Env;
}

export const env = validateEnv();

export type { Env };
