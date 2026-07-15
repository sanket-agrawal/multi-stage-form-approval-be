import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { authenticate } from "../authenticate";

const TEST_SECRET = "my_very_long_test_jwt_secret_that_is_at_least_32_characters_long";

jest.mock("@/config", () => ({
  env: {
    JWT_SECRET: "my_very_long_test_jwt_secret_that_is_at_least_32_characters_long",
  },
}));

describe("authenticate middleware", () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let nextFunction: NextFunction;

  beforeEach(() => {
    mockReq = {
      headers: {},
      path: "/test-path",
    };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    nextFunction = jest.fn();
  });

  it("should fail with 401 if Authorization header is missing", () => {
    authenticate(mockReq as Request, mockRes as Response, nextFunction);

    expect(mockRes.status).toHaveBeenCalledWith(401);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        message: "Missing or malformed authorization header",
      }),
    );
    expect(nextFunction).not.toHaveBeenCalled();
  });

  it("should fail with 401 if Authorization header does not start with Bearer", () => {
    mockReq.headers!.authorization = "Basic dXNlcjpwYXNz";

    authenticate(mockReq as Request, mockRes as Response, nextFunction);

    expect(mockRes.status).toHaveBeenCalledWith(401);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        message: "Missing or malformed authorization header",
      }),
    );
    expect(nextFunction).not.toHaveBeenCalled();
  });

  it("should fail with 401 if token is empty after Bearer", () => {
    mockReq.headers!.authorization = "Bearer ";

    authenticate(mockReq as Request, mockRes as Response, nextFunction);

    expect(mockRes.status).toHaveBeenCalledWith(401);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        message: "Token not provided",
      }),
    );
    expect(nextFunction).not.toHaveBeenCalled();
  });

  it("should successfully authenticate with a valid JWT and set req.user", () => {
    const payload = { userId: "user-123", companyId: "comp-456", role: "ADMIN" };
    const token = jwt.sign(payload, TEST_SECRET, { expiresIn: "1h" });
    mockReq.headers!.authorization = `Bearer ${token}`;

    authenticate(mockReq as Request, mockRes as Response, nextFunction);

    expect(nextFunction).toHaveBeenCalledWith();
    expect(mockReq.user).toEqual(
      expect.objectContaining({
        userId: "user-123",
        companyId: "comp-456",
        role: "ADMIN",
      }),
    );
    expect(mockRes.status).not.toHaveBeenCalled();
  });

  it("should fail with 401 if JWT has expired", () => {
    const payload = { userId: "user-123", companyId: "comp-456", role: "ADMIN" };
    // Sign token that expired 1 hour ago
    const token = jwt.sign(payload, TEST_SECRET, { expiresIn: "-1h" });
    mockReq.headers!.authorization = `Bearer ${token}`;

    authenticate(mockReq as Request, mockRes as Response, nextFunction);

    expect(mockRes.status).toHaveBeenCalledWith(401);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        message: "Token has expired",
      }),
    );
    expect(nextFunction).not.toHaveBeenCalled();
  });

  it("should fail with 401 if JWT is invalid (e.g. wrong secret)", () => {
    const payload = { userId: "user-123", companyId: "comp-456", role: "ADMIN" };
    const token = jwt.sign(payload, "different_secret_key_used_for_signing_tokens", {
      expiresIn: "1h",
    });
    mockReq.headers!.authorization = `Bearer ${token}`;

    authenticate(mockReq as Request, mockRes as Response, nextFunction);

    expect(mockRes.status).toHaveBeenCalledWith(401);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        message: "Invalid token",
      }),
    );
    expect(nextFunction).not.toHaveBeenCalled();
  });
});
