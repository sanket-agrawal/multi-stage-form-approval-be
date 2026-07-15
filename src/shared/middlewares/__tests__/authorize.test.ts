import type { Request, Response, NextFunction } from "express";
import { authorize } from "../authorize";

describe("authorize middleware", () => {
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

  it("should fail with 401 if req.user is missing", () => {
    const middleware = authorize("ADMIN", "MEMBER");
    middleware(mockReq as Request, mockRes as Response, nextFunction);

    expect(mockRes.status).toHaveBeenCalledWith(401);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        message: "Authentication required",
      }),
    );
    expect(nextFunction).not.toHaveBeenCalled();
  });

  it("should fail with 403 if user role is not in allowed roles", () => {
    mockReq.user = { userId: "user-1", companyId: "comp-1", role: "VIEWER" };
    const middleware = authorize("ADMIN", "MEMBER");

    middleware(mockReq as Request, mockRes as Response, nextFunction);

    expect(mockRes.status).toHaveBeenCalledWith(403);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        message: "Insufficient permissions",
      }),
    );
    expect(nextFunction).not.toHaveBeenCalled();
  });

  it("should pass with next() if user role matches one of allowed roles", () => {
    mockReq.user = { userId: "user-1", companyId: "comp-1", role: "ADMIN" };
    const middleware = authorize("ADMIN", "MEMBER");

    middleware(mockReq as Request, mockRes as Response, nextFunction);

    expect(nextFunction).toHaveBeenCalledWith();
    expect(mockRes.status).not.toHaveBeenCalled();
  });
});
