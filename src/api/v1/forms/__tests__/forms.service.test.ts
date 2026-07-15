// Mock ESM-only module before any imports
jest.mock("@paralleldrive/cuid2", () => ({
  createId: () => "mock-cuid-" + Math.random().toString(36).slice(2, 10),
}));

import { prisma } from "@/infra/prisma";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  PaymentRequiredError,
} from "@/shared/middlewares/AppError";
import * as formService from "../forms.service";

// ---------------------------------------------------------------------------
// Mock infrastructure
// ---------------------------------------------------------------------------

const txMock = {
  form: {
    create: jest.fn(),
    update: jest.fn(),
  },
  approvalStage: {
    deleteMany: jest.fn(),
    create: jest.fn(),
  },
  formAuditLog: {
    create: jest.fn(),
  },
};

jest.mock("@/infra/prisma", () => ({
  prisma: {
    form: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    user: {
      findMany: jest.fn(),
    },
    subscription: {
      findUnique: jest.fn(),
    },
    $transaction: jest
      .fn()
      .mockImplementation((cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
  },
}));

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

function createMockForm(overrides: Record<string, unknown> = {}) {
  return {
    id: "form-1",
    title: "Leave Request",
    description: "Request leave",
    status: "DRAFT",
    publicId: null,
    companyId: "company-1",
    version: 1,
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    schema: {
      fields: [{ id: "f-1", label: "Reason", type: "text", required: true, order: 1 }],
      stages: [{ id: "s-1", name: "Manager", order: 1, approverId: "approver-1" }],
    },
    approvalStages: [
      { id: "s-1", name: "Manager", order: 1, approverId: "approver-1", isRequired: true },
    ],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("forms.service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // =========================================================================
  // publishForm
  // =========================================================================
  describe("publishForm", () => {
    it("should publish a DRAFT form when under FREE plan limit", async () => {
      const form = createMockForm();
      const publishedForm = createMockForm({
        status: "PUBLISHED",
        publicId: "abc1234xyz",
      });

      (prisma.form.findFirst as jest.Mock).mockResolvedValue(form);
      (prisma.subscription.findUnique as jest.Mock).mockResolvedValue({
        plan: "FREE",
      });
      (prisma.form.count as jest.Mock).mockResolvedValue(0); // No published forms yet

      txMock.form.update.mockResolvedValue(publishedForm);
      txMock.formAuditLog.create.mockResolvedValue({});

      const result = await formService.publishForm("company-1", "form-1", "user-1");

      expect(prisma.form.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "form-1", companyId: "company-1" },
        }),
      );
      expect(prisma.form.count).toHaveBeenCalledWith({
        where: { companyId: "company-1", status: "PUBLISHED" },
      });
      expect(txMock.form.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: "PUBLISHED" }),
        }),
      );
      expect(result.status).toBe("PUBLISHED");
    });

    it("should throw PaymentRequiredError when FREE plan limit is exceeded", async () => {
      const form = createMockForm();

      (prisma.form.findFirst as jest.Mock).mockResolvedValue(form);
      (prisma.subscription.findUnique as jest.Mock).mockResolvedValue({
        plan: "FREE",
      });
      (prisma.form.count as jest.Mock).mockResolvedValue(1); // Already 1 published form

      await expect(formService.publishForm("company-1", "form-1", "user-1")).rejects.toThrow(
        PaymentRequiredError,
      );

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("should allow publishing when on STARTER (paid) plan regardless of count", async () => {
      const form = createMockForm();
      const publishedForm = createMockForm({
        status: "PUBLISHED",
        publicId: "abc1234xyz",
      });

      (prisma.form.findFirst as jest.Mock).mockResolvedValue(form);
      (prisma.subscription.findUnique as jest.Mock).mockResolvedValue({
        plan: "STARTER",
      });

      txMock.form.update.mockResolvedValue(publishedForm);
      txMock.formAuditLog.create.mockResolvedValue({});

      const result = await formService.publishForm("company-1", "form-1", "user-1");

      // Should NOT check the form count for paid plans
      expect(prisma.form.count).not.toHaveBeenCalled();
      expect(result.status).toBe("PUBLISHED");
    });

    it("should throw ConflictError when form is already published", async () => {
      const form = createMockForm({ status: "PUBLISHED" });

      (prisma.form.findFirst as jest.Mock).mockResolvedValue(form);

      await expect(formService.publishForm("company-1", "form-1", "user-1")).rejects.toThrow(
        ConflictError,
      );
    });

    it("should throw BadRequestError when form is archived", async () => {
      const form = createMockForm({ status: "ARCHIVED" });

      (prisma.form.findFirst as jest.Mock).mockResolvedValue(form);

      await expect(formService.publishForm("company-1", "form-1", "user-1")).rejects.toThrow(
        BadRequestError,
      );
    });

    it("should throw NotFoundError when form does not exist", async () => {
      (prisma.form.findFirst as jest.Mock).mockResolvedValue(null);

      await expect(formService.publishForm("company-1", "nonexistent", "user-1")).rejects.toThrow(
        NotFoundError,
      );
    });

    it("should throw BadRequestError when form has no approval stages", async () => {
      const form = createMockForm({ approvalStages: [] });

      (prisma.form.findFirst as jest.Mock).mockResolvedValue(form);
      (prisma.subscription.findUnique as jest.Mock).mockResolvedValue({
        plan: "FREE",
      });
      (prisma.form.count as jest.Mock).mockResolvedValue(0);

      await expect(formService.publishForm("company-1", "form-1", "user-1")).rejects.toThrow(
        BadRequestError,
      );
    });
  });

  // =========================================================================
  // updateForm
  // =========================================================================
  describe("updateForm", () => {
    it("should update a DRAFT form successfully", async () => {
      const form = createMockForm({ status: "DRAFT" });
      const updatedForm = createMockForm({
        title: "Updated Title",
        version: 2,
      });

      (prisma.form.findFirst as jest.Mock).mockResolvedValue(form);
      (prisma.user.findMany as jest.Mock).mockResolvedValue([{ id: "approver-1" }]);

      txMock.form.update.mockResolvedValue(updatedForm);
      txMock.formAuditLog.create.mockResolvedValue({});

      const result = await formService.updateForm("company-1", "form-1", "user-1", {
        title: "Updated Title",
      });

      expect(txMock.form.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "form-1" },
        }),
      );
      expect(result.title).toBe("Updated Title");
    });

    it("should throw ConflictError when trying to edit a PUBLISHED form", async () => {
      const form = createMockForm({ status: "PUBLISHED" });

      (prisma.form.findFirst as jest.Mock).mockResolvedValue(form);

      await expect(
        formService.updateForm("company-1", "form-1", "user-1", {
          title: "New Title",
        }),
      ).rejects.toThrow(ConflictError);

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("should throw NotFoundError when form does not exist", async () => {
      (prisma.form.findFirst as jest.Mock).mockResolvedValue(null);

      await expect(
        formService.updateForm("company-1", "nonexistent", "user-1", {
          title: "New Title",
        }),
      ).rejects.toThrow(NotFoundError);
    });
  });
});
