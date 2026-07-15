import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { validateRequest } from "../validateRequest";

describe("validateRequest middleware", () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let nextFunction: NextFunction;

  const testSchema = z.object({
    name: z.string().min(3),
    age: z.number().int().positive(),
  });

  beforeEach(() => {
    mockReq = {
      body: {},
    };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    nextFunction = jest.fn();
  });

  it("should validate valid body successfully and modify req.body", () => {
    mockReq.body = { name: "Alice", age: 30, extra: "ignored" }; // Zod schema parses/strips if not strictly checked, wait, the schema doesn't use strict, so it will strip extra keys
    const middleware = validateRequest(testSchema);

    middleware(mockReq as Request, mockRes as Response, nextFunction);

    expect(mockReq.body).toEqual({ name: "Alice", age: 30 }); // extra should be stripped
    expect(nextFunction).toHaveBeenCalledWith();
    expect(mockRes.status).not.toHaveBeenCalled();
  });

  it("should return 400 error response if validation fails", () => {
    mockReq.body = { name: "Al", age: -5 }; // name too short, age negative
    const middleware = validateRequest(testSchema);

    middleware(mockReq as Request, mockRes as Response, nextFunction);

    expect(nextFunction).not.toHaveBeenCalled();
    expect(mockRes.status).toHaveBeenCalledWith(400);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        statusCode: 400,
        message: "Validation failed",
        data: expect.arrayContaining([
          expect.objectContaining({ field: "name" }),
          expect.objectContaining({ field: "age" }),
        ]),
      }),
    );
  });

  it("should pass unexpected non-Zod errors to next()", () => {
    const errorSchema = {
      parse: jest.fn().mockImplementation(() => {
        throw new Error("Unexpected error during parsing");
      }),
    } as any;

    const middleware = validateRequest(errorSchema);
    middleware(mockReq as Request, mockRes as Response, nextFunction);

    expect(nextFunction).toHaveBeenCalledWith(expect.any(Error));
    expect(mockRes.status).not.toHaveBeenCalled();
  });
});
