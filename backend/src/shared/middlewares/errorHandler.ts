import type { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { AppError } from "./AppError";
import { errorResponse } from "@/shared/utils/apiResponse";
import { logger } from "@/shared/utils/logger";

/**
 * Maps Prisma error codes to user-friendly messages.
 */
function handlePrismaError(err: Prisma.PrismaClientKnownRequestError): {
  statusCode: number;
  message: string;
} {
  switch (err.code) {
    case "P2002": {
      const target = (err.meta?.["target"] as string[])?.join(", ") ?? "field";
      return { statusCode: 409, message: `Duplicate value for: ${target}` };
    }
    case "P2025":
      return { statusCode: 404, message: "Record not found" };
    case "P2003":
      return { statusCode: 400, message: "Invalid reference — related record does not exist" };
    case "P2014":
      return { statusCode: 400, message: "Relation violation — required relation would be broken" };
    default:
      return { statusCode: 400, message: `Database error: ${err.code}` };
  }
}

/**
 * Formats a ZodError into a clean validation message.
 */
function handleZodError(err: ZodError): { statusCode: number; message: string; data: unknown } {
  const errors = err.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  }));
  return {
    statusCode: 422,
    message: "Validation failed",
    data: errors,
  };
}

/**
 * Global error handler — must be registered LAST in the middleware chain.
 * Differentiates AppError, ZodError, PrismaError, and unknown errors.
 */
export function errorHandler(
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  // ---- AppError (operational) ----
  if (err instanceof AppError) {
    if (!err.isOperational) {
      logger.error("Non-operational AppError", {
        error: err.message,
        stack: err.stack,
        path: req.path,
        method: req.method,
      });
    }

    errorResponse(res, err.message, err.statusCode);
    return;
  }

  // ---- Zod Validation Error ----
  if (err instanceof ZodError) {
    const { statusCode, message, data } = handleZodError(err);
    errorResponse(res, message, statusCode, data);
    return;
  }

  // ---- Prisma Known Request Error ----
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    const { statusCode, message } = handlePrismaError(err);
    errorResponse(res, message, statusCode);
    return;
  }

  // ---- Prisma Validation Error ----
  if (err instanceof Prisma.PrismaClientValidationError) {
    logger.warn("Prisma validation error", { error: err.message, path: req.path });
    errorResponse(res, "Invalid database query", 400);
    return;
  }

  // ---- Unknown / programming error ----
  logger.error("Unhandled error", {
    error: err.message,
    stack: err.stack,
    path: req.path,
    method: req.method,
  });

  const message =
    process.env["NODE_ENV"] === "production" ? "Internal Server Error" : err.message;

  errorResponse(res, message, 500);
}
