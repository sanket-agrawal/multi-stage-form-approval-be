import type { Request, Response, NextFunction } from "express";
import { invalidJson } from "../invalidJson";

describe("invalidJson middleware", () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let nextFunction: NextFunction;

  beforeEach(() => {
    mockReq = {};
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    nextFunction = jest.fn();
  });

  it("should intercept SyntaxError from json parsing with status 400 and type entity.parse.failed", () => {
    const error = new SyntaxError("Unexpected token } in JSON at position 12") as any;
    error.status = 400;
    error.type = "entity.parse.failed";

    invalidJson(error, mockReq as Request, mockRes as Response, nextFunction);

    expect(mockRes.status).toHaveBeenCalledWith(400);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        statusCode: 400,
        message: "Invalid JSON in request body",
      }),
    );
    expect(nextFunction).not.toHaveBeenCalled();
  });

  it("should pass other SyntaxErrors to next()", () => {
    const error = new SyntaxError("Some other syntax error");

    invalidJson(error, mockReq as Request, mockRes as Response, nextFunction);

    expect(mockRes.status).not.toHaveBeenCalled();
    expect(nextFunction).toHaveBeenCalledWith(error);
  });

  it("should pass other errors to next()", () => {
    const error = new Error("Standard error");

    invalidJson(error as any, mockReq as Request, mockRes as Response, nextFunction);

    expect(mockRes.status).not.toHaveBeenCalled();
    expect(nextFunction).toHaveBeenCalledWith(error);
  });
});
