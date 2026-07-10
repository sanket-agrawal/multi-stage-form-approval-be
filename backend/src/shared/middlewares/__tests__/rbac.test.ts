import type { Request, Response, NextFunction } from "express";
import { rbac } from "../rbac";
import { ForbiddenError } from "../AppError";

describe("rbac middleware", () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let nextFunction: NextFunction;

  beforeEach(() => {
    mockReq = {};
    mockRes = {};
    nextFunction = jest.fn();
  });

  it("should throw ForbiddenError if req.user has no role", () => {
    mockReq.user = undefined;
    const middleware = rbac("ADMIN");

    expect(() => {
      middleware(mockReq as Request, mockRes as Response, nextFunction);
    }).toThrow(ForbiddenError);
    expect(nextFunction).not.toHaveBeenCalled();
  });

  it("should throw ForbiddenError if user role is not allowed", () => {
    (mockReq as any).user = { role: "MEMBER" };
    const middleware = rbac("ADMIN", "SUPER_ADMIN");

    expect(() => {
      middleware(mockReq as Request, mockRes as Response, nextFunction);
    }).toThrow(ForbiddenError);
    expect(nextFunction).not.toHaveBeenCalled();
  });

  it("should call next() if user role is allowed", () => {
    (mockReq as any).user = { role: "ADMIN" };
    const middleware = rbac("ADMIN", "SUPER_ADMIN");

    middleware(mockReq as Request, mockRes as Response, nextFunction);

    expect(nextFunction).toHaveBeenCalledWith();
  });
});
