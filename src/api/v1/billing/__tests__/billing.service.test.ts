import { prisma } from "@/infra/prisma";
import { BadRequestError, ConflictError, NotFoundError } from "@/shared/middlewares/AppError";
import * as billingService from "../billing.service";

// ---------------------------------------------------------------------------
// Mock infrastructure
// ---------------------------------------------------------------------------

const mockRazorpaySubscriptionsCreate = jest.fn();
jest.mock("@/infra/razorpay", () => ({
  getRazorpayClient: () => ({
    subscriptions: {
      create: mockRazorpaySubscriptionsCreate,
    },
  }),
  verifyWebhookSignature: jest.fn(),
}));

import { verifyWebhookSignature } from "@/infra/razorpay";

const redisMock = {
  get: jest.fn().mockResolvedValue(null),
  set: jest.fn().mockResolvedValue("OK"),
};
jest.mock("@/infra/redis", () => ({
  getRedisClient: () => redisMock,
}));

const mockQueueAdd = jest.fn().mockResolvedValue({});
jest.mock("@/infra/bullmq", () => ({
  getQueue: () => ({
    add: mockQueueAdd,
  }),
}));

jest.mock("@/infra/prisma", () => ({
  prisma: {
    company: {
      findUnique: jest.fn(),
    },
    subscription: {
      upsert: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
  },
}));

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("billing.service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Default env
    process.env["RAZORPAY_PLAN_ID"] = "plan_test_123";
  });

  afterEach(() => {
    delete process.env["RAZORPAY_PLAN_ID"];
  });

  // =========================================================================
  // createCheckout
  // =========================================================================
  describe("createCheckout", () => {
    it("should create a Razorpay subscription and return checkout URL", async () => {
      (prisma.company.findUnique as jest.Mock).mockResolvedValue({
        id: "company-1",
        name: "Acme Corp",
        subscription: { plan: "FREE", status: "ACTIVE" },
      });

      mockRazorpaySubscriptionsCreate.mockResolvedValue({
        id: "sub_razorpay_123",
        short_url: "https://rzp.io/checkout/abc",
      });

      (prisma.subscription.upsert as jest.Mock).mockResolvedValue({});

      const result = await billingService.createCheckout("company-1");

      expect(prisma.company.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "company-1" },
        }),
      );
      expect(mockRazorpaySubscriptionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          plan_id: "plan_test_123",
          total_count: 12,
        }),
      );
      expect(prisma.subscription.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { companyId: "company-1" },
        }),
      );
      expect(result).toEqual({
        subscriptionId: "sub_razorpay_123",
        checkoutUrl: "https://rzp.io/checkout/abc",
      });
    });

    it("should throw ConflictError if company is already on a paid plan", async () => {
      (prisma.company.findUnique as jest.Mock).mockResolvedValue({
        id: "company-1",
        name: "Acme Corp",
        subscription: { plan: "STARTER", status: "ACTIVE" },
      });

      await expect(billingService.createCheckout("company-1")).rejects.toThrow(ConflictError);

      expect(mockRazorpaySubscriptionsCreate).not.toHaveBeenCalled();
    });

    it("should throw NotFoundError if company does not exist", async () => {
      (prisma.company.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(billingService.createCheckout("nonexistent")).rejects.toThrow(NotFoundError);
    });

    it("should throw BadRequestError if Razorpay plan ID is not configured", async () => {
      delete process.env["RAZORPAY_PLAN_ID"];

      (prisma.company.findUnique as jest.Mock).mockResolvedValue({
        id: "company-1",
        name: "Acme Corp",
        subscription: { plan: "FREE", status: "ACTIVE" },
      });

      await expect(billingService.createCheckout("company-1")).rejects.toThrow(BadRequestError);
    });

    it("should throw BadRequestError when Razorpay API call fails", async () => {
      (prisma.company.findUnique as jest.Mock).mockResolvedValue({
        id: "company-1",
        name: "Acme Corp",
        subscription: { plan: "FREE", status: "ACTIVE" },
      });

      mockRazorpaySubscriptionsCreate.mockRejectedValue(new Error("Razorpay API error"));

      await expect(billingService.createCheckout("company-1")).rejects.toThrow(BadRequestError);
    });
  });

  // =========================================================================
  // processWebhook
  // =========================================================================
  describe("processWebhook", () => {
    const validPayload = {
      event: "subscription.activated",
      account_id: "acc_123",
      created_at: 1700000000,
      payload: {
        subscription: {
          entity: { id: "sub_razorpay_123" },
        },
      },
    };

    it("should verify signature, check idempotency, and queue event", async () => {
      (verifyWebhookSignature as jest.Mock).mockReturnValue(true);
      redisMock.get.mockResolvedValue(null); // Not processed yet

      await billingService.processWebhook(
        JSON.stringify(validPayload),
        "valid-signature",
        validPayload,
      );

      expect(verifyWebhookSignature).toHaveBeenCalledWith(
        JSON.stringify(validPayload),
        "valid-signature",
      );
      expect(redisMock.get).toHaveBeenCalledWith(expect.stringContaining("webhook:razorpay:"));
      expect(redisMock.set).toHaveBeenCalledWith(
        expect.stringContaining("webhook:razorpay:"),
        "processing",
        "EX",
        86400,
      );
      expect(mockQueueAdd).toHaveBeenCalledWith(
        "billing:subscription.activated",
        expect.objectContaining({
          eventType: "subscription.activated",
        }),
        expect.objectContaining({ attempts: 3 }),
      );
    });

    it("should throw BadRequestError if webhook signature is invalid", async () => {
      (verifyWebhookSignature as jest.Mock).mockReturnValue(false);

      await expect(
        billingService.processWebhook("raw-body", "invalid-signature", validPayload),
      ).rejects.toThrow(BadRequestError);

      expect(redisMock.get).not.toHaveBeenCalled();
      expect(mockQueueAdd).not.toHaveBeenCalled();
    });

    it("should skip processing if event was already processed (idempotency)", async () => {
      (verifyWebhookSignature as jest.Mock).mockReturnValue(true);
      redisMock.get.mockResolvedValue("processing"); // Already processed

      await billingService.processWebhook(
        JSON.stringify(validPayload),
        "valid-signature",
        validPayload,
      );

      // Should NOT queue the event again
      expect(mockQueueAdd).not.toHaveBeenCalled();
    });

    it("should throw BadRequestError if event type is missing", async () => {
      (verifyWebhookSignature as jest.Mock).mockReturnValue(true);
      redisMock.get.mockResolvedValue(null);

      const payloadNoEvent = { account_id: "acc_123", created_at: 1700000000 };

      await expect(
        billingService.processWebhook(
          JSON.stringify(payloadNoEvent),
          "valid-signature",
          payloadNoEvent,
        ),
      ).rejects.toThrow(BadRequestError);
    });
  });
});
