import type { Request, Response, NextFunction } from "express";
import { checkPlanLimit } from "../checkPlanLimit";
import { prisma } from "@/infra/prisma";

jest.mock("@/infra/prisma", () => ({
  prisma: {
    subscription: {
      findUnique: jest.fn(),
    },
    user: {
      count: jest.fn(),
    },
    form: {
      count: jest.fn(),
    },
  },
}));

describe("checkPlanLimit middleware", () => {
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
    jest.clearAllMocks();
  });

  it("should fail with 401 if req.user is missing", async () => {
    const middleware = checkPlanLimit("members");
    await middleware(mockReq as Request, mockRes as Response, nextFunction);

    expect(mockRes.status).toHaveBeenCalledWith(401);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        message: "Authentication required",
      }),
    );
    expect(nextFunction).not.toHaveBeenCalled();
  });

  it("should bypass limit check if subscription plan allows Infinity (e.g. STARTER)", async () => {
    mockReq.user = { userId: "user-1", companyId: "comp-1", role: "ADMIN" };
    (prisma.subscription.findUnique as jest.Mock).mockResolvedValue({
      plan: "STARTER",
    });

    const middleware = checkPlanLimit("members");
    await middleware(mockReq as Request, mockRes as Response, nextFunction);

    expect(nextFunction).toHaveBeenCalledWith();
    expect(prisma.user.count).not.toHaveBeenCalled();
  });

  it("should check limit and pass if current count is less than allowed for FREE plan", async () => {
    mockReq.user = { userId: "user-1", companyId: "comp-1", role: "ADMIN" };
    // No subscription found -> defaults to FREE (limit = 5)
    (prisma.subscription.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.user.count as jest.Mock).mockResolvedValue(3); // Under the 5 limit

    const middleware = checkPlanLimit("members");
    await middleware(mockReq as Request, mockRes as Response, nextFunction);

    expect(nextFunction).toHaveBeenCalledWith();
    expect(mockRes.status).not.toHaveBeenCalled();
  });

  it("should block request with 402 if current count reaches limit for FREE plan (members limit: 5)", async () => {
    mockReq.user = { userId: "user-1", companyId: "comp-1", role: "ADMIN" };
    (prisma.subscription.findUnique as jest.Mock).mockResolvedValue({
      plan: "FREE",
    });
    (prisma.user.count as jest.Mock).mockResolvedValue(5); // At the limit

    const middleware = checkPlanLimit("members");
    await middleware(mockReq as Request, mockRes as Response, nextFunction);

    expect(nextFunction).not.toHaveBeenCalled();
    expect(mockRes.status).toHaveBeenCalledWith(402);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        statusCode: 402,
        message: expect.stringContaining("reached the members limit"),
        data: expect.objectContaining({
          resource: "members",
          currentCount: 5,
          maxAllowed: 5,
          plan: "FREE",
          upgradeRequired: true,
        }),
      }),
    );
  });

  it("should block request with 402 if current count reaches limit for FREE plan (formTemplates limit: 1)", async () => {
    mockReq.user = { userId: "user-1", companyId: "comp-1", role: "ADMIN" };
    (prisma.subscription.findUnique as jest.Mock).mockResolvedValue({
      plan: "FREE",
    });
    (prisma.form.count as jest.Mock).mockResolvedValue(1); // At limit of 1

    const middleware = checkPlanLimit("formTemplates");
    await middleware(mockReq as Request, mockRes as Response, nextFunction);

    expect(nextFunction).not.toHaveBeenCalled();
    expect(mockRes.status).toHaveBeenCalledWith(402);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        statusCode: 402,
        message: expect.stringContaining("reached the formTemplates limit"),
      }),
    );
  });
});
