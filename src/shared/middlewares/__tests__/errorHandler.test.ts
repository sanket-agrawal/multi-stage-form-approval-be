import type { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { errorHandler } from "../errorHandler";
import { AppError, BadRequestError } from "../AppError";

describe("errorHandler middleware", () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let nextFunction: NextFunction;
  let originalEnv: string | undefined;

  beforeEach(() => {
    mockReq = {
      path: "/test-path",
      method: "POST",
    };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    nextFunction = jest.fn();
    originalEnv = process.env["NODE_ENV"];
  });

  afterEach(() => {
    process.env["NODE_ENV"] = originalEnv;
  });

  it("should handle operational AppError correctly", () => {
    const error = new BadRequestError("Invalid email address");

    errorHandler(error, mockReq as Request, mockRes as Response, nextFunction);

    expect(mockRes.status).toHaveBeenCalledWith(400);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        statusCode: 400,
        message: "Invalid email address",
      }),
    );
  });

  it("should handle non-operational AppError correctly", () => {
    const error = new AppError("System broke", 500, false);

    errorHandler(error, mockReq as Request, mockRes as Response, nextFunction);

    expect(mockRes.status).toHaveBeenCalledWith(500);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        statusCode: 500,
        message: "System broke",
      }),
    );
  });

  it("should handle ZodError and return 422 with validation errors details", () => {
    const zodError = new ZodError([
      {
        code: "invalid_type",
        expected: "string",
        received: "number",
        path: ["username"],
        message: "Expected string, received number",
      } as any,
    ]);

    errorHandler(zodError, mockReq as Request, mockRes as Response, nextFunction);

    expect(mockRes.status).toHaveBeenCalledWith(422);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        statusCode: 422,
        message: "Validation failed",
        data: expect.arrayContaining([
          expect.objectContaining({
            path: "username",
            message: "Expected string, received number",
          }),
        ]),
      }),
    );
  });

  describe("PrismaClientKnownRequestError handling", () => {
    it("should map P2002 to 409 Conflict Error", () => {
      const error = new Prisma.PrismaClientKnownRequestError("Duplicate key error", {
        code: "P2002",
        clientVersion: "6.0.0",
        meta: { target: ["email"] },
      });

      errorHandler(error, mockReq as Request, mockRes as Response, nextFunction);

      expect(mockRes.status).toHaveBeenCalledWith(409);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          statusCode: 409,
          message: "Duplicate value for: email",
        }),
      );
    });

    it("should map P2025 to 404 Not Found Error", () => {
      const error = new Prisma.PrismaClientKnownRequestError("Record not found", {
        code: "P2025",
        clientVersion: "6.0.0",
      });

      errorHandler(error, mockReq as Request, mockRes as Response, nextFunction);

      expect(mockRes.status).toHaveBeenCalledWith(404);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 404,
          message: "Record not found",
        }),
      );
    });

    it("should map P2003 to 400 Bad Request Error", () => {
      const error = new Prisma.PrismaClientKnownRequestError("Foreign key constraint failed", {
        code: "P2003",
        clientVersion: "6.0.0",
      });

      errorHandler(error, mockReq as Request, mockRes as Response, nextFunction);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 400,
          message: "Invalid reference — related record does not exist",
        }),
      );
    });

    it("should map P2014 to 400 Bad Request Error", () => {
      const error = new Prisma.PrismaClientKnownRequestError("Required relation broken", {
        code: "P2014",
        clientVersion: "6.0.0",
      });

      errorHandler(error, mockReq as Request, mockRes as Response, nextFunction);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 400,
          message: "Relation violation — required relation would be broken",
        }),
      );
    });

    it("should map default unknown Prisma code to 400", () => {
      const error = new Prisma.PrismaClientKnownRequestError("Other error", {
        code: "P9999",
        clientVersion: "6.0.0",
      });

      errorHandler(error, mockReq as Request, mockRes as Response, nextFunction);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 400,
          message: "Database error: P9999",
        }),
      );
    });
  });

  it("should handle PrismaClientValidationError and return 400", () => {
    const error = new Prisma.PrismaClientValidationError("Validation failed", {
      clientVersion: "6.0.0",
    });

    errorHandler(error, mockReq as Request, mockRes as Response, nextFunction);

    expect(mockRes.status).toHaveBeenCalledWith(400);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        statusCode: 400,
        message: "Invalid database query",
      }),
    );
  });

  describe("Unknown general errors", () => {
    it("should return actual error message in development environment", () => {
      process.env["NODE_ENV"] = "development";
      const error = new Error("Something really weird happened");

      errorHandler(error, mockReq as Request, mockRes as Response, nextFunction);

      expect(mockRes.status).toHaveBeenCalledWith(500);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 500,
          message: "Something really weird happened",
        }),
      );
    });

    it("should hide actual error message with Internal Server Error in production environment", () => {
      process.env["NODE_ENV"] = "production";
      const error = new Error("Database credentials exposed in stack trace!");

      errorHandler(error, mockReq as Request, mockRes as Response, nextFunction);

      expect(mockRes.status).toHaveBeenCalledWith(500);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 500,
          message: "Internal Server Error",
        }),
      );
    });
  });
});
