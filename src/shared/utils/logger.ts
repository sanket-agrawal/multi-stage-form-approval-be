import winston from "winston";
import path from "path";

// ---------------------------------------------------------------------------
// Sensitive fields that must NEVER appear in logs
// ---------------------------------------------------------------------------
const SENSITIVE_FIELDS = new Set([
  "password",
  "token",
  "apiKey",
  "api_key",
  "apikey",
  "secret",
  "authorization",
  "cookie",
  "creditCard",
  "credit_card",
  "ssn",
  "refreshToken",
  "refresh_token",
  "accessToken",
  "access_token",
]);

/**
 * Recursively redacts sensitive keys from an object.
 */
function redactSensitive(obj: unknown): unknown {
  if (obj === null || obj === undefined) {
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map(redactSensitive);
  }

  if (typeof obj === "object") {
    const redacted: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      if (SENSITIVE_FIELDS.has(key.toLowerCase())) {
        redacted[key] = "[REDACTED]";
      } else {
        redacted[key] = redactSensitive(value);
      }
    }
    return redacted;
  }

  return obj;
}

// ---------------------------------------------------------------------------
// Custom formats
// ---------------------------------------------------------------------------
const redactFormat = winston.format((info) => {
  return redactSensitive(info) as winston.Logform.TransformableInfo;
});

const nodeEnv = process.env["NODE_ENV"] ?? "development";
const logLevel = process.env["LOG_LEVEL"] ?? "debug";

// Custom log levels matching the spec: error, warn, info, http, debug
const customLevels: winston.config.AbstractConfigSetLevels = {
  error: 0,
  warn: 1,
  info: 2,
  http: 3,
  debug: 4,
};

const customColors: winston.config.AbstractConfigSetColors = {
  error: "red bold",
  warn: "yellow bold",
  info: "cyan",
  http: "magenta",
  debug: "gray",
};

winston.addColors(customColors);

// ---------------------------------------------------------------------------
// Transports
// ---------------------------------------------------------------------------
function buildTransports(): winston.transport[] {
  const transports: winston.transport[] = [];

  if (nodeEnv === "production") {
    // Production: structured JSON with contextual fields
    transports.push(
      new winston.transports.Console({
        format: winston.format.combine(
          redactFormat(),
          winston.format.timestamp({ format: "ISO" }),
          winston.format.errors({ stack: true }),
          winston.format.json(),
        ),
      }),
    );

    // Also write error-level logs to a file
    transports.push(
      new winston.transports.File({
        filename: path.join("logs", "error.log"),
        level: "error",
        format: winston.format.combine(
          redactFormat(),
          winston.format.timestamp({ format: "ISO" }),
          winston.format.errors({ stack: true }),
          winston.format.json(),
        ),
        maxsize: 10 * 1024 * 1024, // 10 MB
        maxFiles: 5,
      }),
    );
  } else {
    // Development: colorized pretty print
    transports.push(
      new winston.transports.Console({
        format: winston.format.combine(
          redactFormat(),
          winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss.SSS" }),
          winston.format.errors({ stack: true }),
          winston.format.colorize({ all: true }),
          winston.format.printf(({ timestamp, level, message, stack, ...meta }) => {
            const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : "";
            const stackStr = stack ? `\n${String(stack)}` : "";
            return `[${String(timestamp)}] ${level}: ${String(message)}${metaStr}${stackStr}`;
          }),
        ),
      }),
    );
  }

  return transports;
}

// ---------------------------------------------------------------------------
// Logger instance
// ---------------------------------------------------------------------------
export const logger = winston.createLogger({
  levels: customLevels,
  level: logLevel,
  transports: buildTransports(),
  exitOnError: false,
});

// ---------------------------------------------------------------------------
// Morgan stream — pipes HTTP logs through Winston at the "http" level
// ---------------------------------------------------------------------------
export const morganStream: { write: (message: string) => void } = {
  write: (message: string) => {
    logger.log("http", message.trim());
  },
};
