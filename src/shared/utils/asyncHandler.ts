import type { Request, Response, NextFunction } from "express";

/**
 * Wraps an async Express route handler to automatically catch errors
 * and forward them to the error-handling middleware via next().
 */
export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
