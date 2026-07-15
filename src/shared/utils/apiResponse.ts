import type { Response } from "express";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface ApiResponsePayload<T> {
  success: boolean;
  statusCode: number;
  message: string;
  data: T | null;
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
    totalPages?: number;
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Send a success response.
 */
export function successResponse<T>(
  res: Response,
  data: T,
  message = "Success",
  statusCode = 200,
): Response {
  const body: ApiResponsePayload<T> = {
    success: true,
    statusCode,
    message,
    data,
  };
  return res.status(statusCode).json(body);
}

/**
 * Send an error response.
 */
export function errorResponse(
  res: Response,
  message = "Internal Server Error",
  statusCode = 500,
  data: unknown = null,
): Response {
  const body: ApiResponsePayload<unknown> = {
    success: false,
    statusCode,
    message,
    data,
  };
  return res.status(statusCode).json(body);
}

/**
 * Send a paginated success response.
 */
export function paginatedResponse<T>(
  res: Response,
  data: T[],
  meta: { page: number; limit: number; total: number },
  message = "Success",
  statusCode = 200,
): Response {
  const totalPages = Math.ceil(meta.total / meta.limit);

  const body: ApiResponsePayload<T[]> = {
    success: true,
    statusCode,
    message,
    data,
    meta: {
      ...meta,
      totalPages,
    },
  };
  return res.status(statusCode).json(body);
}
