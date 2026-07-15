import { prisma } from "@/infra/prisma";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "@/shared/middlewares/AppError";
import * as submissionService from "../submissions.service";

// ---------------------------------------------------------------------------
// Mock infrastructure
// ---------------------------------------------------------------------------

const mockEnqueueNotification = jest.fn();
jest.mock("@/infra/notifications/notificationQueue", () => ({
  enqueueNotification: (...args: unknown[]) => mockEnqueueNotification(...args),
}));

const txMock = {
  submission: {
    create: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  approval: {
    findFirst: jest.fn(),
    update: jest.fn(),
  },
  approvalLog: {
    create: jest.fn(),
  },
  $queryRaw: jest.fn(),
};

jest.mock("@/infra/prisma", () => ({
  prisma: {
    form: {
      findFirst: jest.fn(),
    },
    submission: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
    },
    approval: {
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    approvalLog: {
      create: jest.fn(),
    },
    $transaction: jest
      .fn()
      .mockImplementation((cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
  },
}));

// ---------------------------------------------------------------------------
// Test data factories
// ---------------------------------------------------------------------------

function createMockForm(overrides: Record<string, unknown> = {}) {
  return {
    id: "form-1",
    title: "Leave Request",
    description: "Request for leave",
    status: "PUBLISHED",
    publicId: "abc123xyz0",
    companyId: "company-1",
    schema: {
      fields: [
        { id: "field-1", label: "Reason", type: "text", required: true, order: 1 },
        { id: "field-2", label: "Days", type: "number", required: false, order: 2 },
      ],
      stages: [
        { id: "stage-1", name: "Manager Review", order: 1, approverId: "approver-1" },
        { id: "stage-2", name: "HR Review", order: 2, approverId: "approver-2" },
      ],
    },
    approvalStages: [
      { id: "stage-1", name: "Manager Review", order: 1, approverId: "approver-1" },
      { id: "stage-2", name: "HR Review", order: 2, approverId: "approver-2" },
    ],
    ...overrides,
  };
}

function createMockSubmission(overrides: Record<string, unknown> = {}) {
  return {
    id: "sub-1",
    data: { "field-1": "Vacation", "field-2": 5 },
    formSnapshot: {
      fields: [
        { id: "field-1", label: "Reason", type: "text", required: true, order: 1 },
        { id: "field-2", label: "Days", type: "number", required: false, order: 2 },
      ],
      stages: [],
    },
    status: "IN_REVIEW",
    currentStageOrder: 1,
    formId: "form-1",
    submitterId: "user-1",
    companyId: "company-1",
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    form: { id: "form-1", title: "Leave Request", description: "Request for leave" },
    submitter: { id: "user-1", firstName: "Alice", lastName: "Smith", email: "alice@example.com" },
    approvals: [
      {
        id: "approval-1",
        status: "PENDING",
        stageOrder: 1,
        stageName: "Manager Review",
        comment: null,
        actedAt: null,
        approverId: "approver-1",
        approver: { id: "approver-1", firstName: "Bob", lastName: "Mgr", email: "bob@example.com" },
      },
      {
        id: "approval-2",
        status: "WAITING",
        stageOrder: 2,
        stageName: "HR Review",
        comment: null,
        actedAt: null,
        approverId: "approver-2",
        approver: {
          id: "approver-2",
          firstName: "Carol",
          lastName: "HR",
          email: "carol@example.com",
        },
      },
    ],
    approvalLogs: [
      {
        id: "log-1",
        action: "SUBMITTED",
        comment: null,
        stageOrder: 0,
        createdAt: new Date("2026-01-01"),
        actor: { id: "user-1", firstName: "Alice", lastName: "Smith" },
      },
    ],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("submissions.service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // =========================================================================
  // createSubmission
  // =========================================================================
  describe("createSubmission", () => {
    it("should create a submission with valid data and enqueue notification", async () => {
      const mockForm = createMockForm();
      const mockCreated = createMockSubmission();

      (prisma.form.findFirst as jest.Mock).mockResolvedValue(mockForm);
      txMock.submission.create.mockResolvedValue(mockCreated);
      txMock.approvalLog.create.mockResolvedValue({});
      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        firstName: "Alice",
        lastName: "Smith",
      });
      mockEnqueueNotification.mockResolvedValue(undefined);

      const result = await submissionService.createSubmission("user-1", "company-1", {
        formId: "form-1",
        data: { "field-1": "Vacation", "field-2": 5 },
      });

      expect(prisma.form.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "form-1", status: "PUBLISHED" },
        }),
      );
      expect(txMock.submission.create).toHaveBeenCalledTimes(1);
      expect(txMock.approvalLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ action: "SUBMITTED", stageOrder: 0 }),
        }),
      );
      expect(mockEnqueueNotification).toHaveBeenCalledWith(
        expect.objectContaining({ type: "STAGE_PENDING" }),
      );
      expect(result.id).toBe("sub-1");
      expect(result.status).toBe("IN_REVIEW");
    });

    it("should throw NotFoundError when form does not exist", async () => {
      (prisma.form.findFirst as jest.Mock).mockResolvedValue(null);

      await expect(
        submissionService.createSubmission("user-1", "company-1", {
          formId: "nonexistent",
          data: { "field-1": "test" },
        }),
      ).rejects.toThrow(NotFoundError);
    });

    it("should throw BadRequestError when form has no approval stages", async () => {
      const formNoStages = createMockForm({ approvalStages: [] });
      (prisma.form.findFirst as jest.Mock).mockResolvedValue(formNoStages);

      await expect(
        submissionService.createSubmission("user-1", "company-1", {
          formId: "form-1",
          data: { "field-1": "test" },
        }),
      ).rejects.toThrow(BadRequestError);
    });

    it("should throw BadRequestError when required field is missing", async () => {
      const mockForm = createMockForm();
      (prisma.form.findFirst as jest.Mock).mockResolvedValue(mockForm);

      // Missing field-1 which is required
      await expect(
        submissionService.createSubmission("user-1", "company-1", {
          formId: "form-1",
          data: { "field-2": 5 },
        }),
      ).rejects.toThrow(BadRequestError);
    });
  });

  // =========================================================================
  // approveSubmission
  // =========================================================================
  describe("approveSubmission", () => {
    it("should approve the current stage when called by assigned approver", async () => {
      const submission = createMockSubmission();
      const updatedSubmission = createMockSubmission({
        currentStageOrder: 2,
        approvals: [
          { ...submission.approvals[0], status: "APPROVED", actedAt: new Date() },
          { ...submission.approvals[1], status: "PENDING" },
        ],
      });

      (prisma.submission.findUnique as jest.Mock).mockResolvedValue(submission);

      // SELECT FOR UPDATE returns current approval
      txMock.$queryRaw.mockResolvedValue([
        {
          id: "approval-1",
          status: "PENDING",
          approver_id: "approver-1",
          stage_order: 1,
          stage_name: "Manager Review",
        },
      ]);
      txMock.approval.update.mockResolvedValue({});
      txMock.approvalLog.create.mockResolvedValue({});

      // progressSubmission needs findFirst + update
      txMock.approval.findFirst.mockResolvedValue({
        id: "approval-2",
        stageOrder: 2,
        status: "WAITING",
      });
      txMock.submission.update.mockResolvedValue({});
      txMock.submission.findUnique.mockResolvedValue(updatedSubmission);

      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        firstName: "Bob",
        lastName: "Mgr",
      });
      mockEnqueueNotification.mockResolvedValue(undefined);

      const result = await submissionService.approveSubmission("sub-1", "approver-1", {
        comment: "Looks good",
      });

      expect(txMock.approval.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: "APPROVED" }),
        }),
      );
      expect(txMock.approvalLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ action: "APPROVED", stageOrder: 1 }),
        }),
      );
      expect(result).toBeDefined();
    });

    it("should throw ForbiddenError when user is not the assigned approver", async () => {
      const submission = createMockSubmission();
      (prisma.submission.findUnique as jest.Mock).mockResolvedValue(submission);

      txMock.$queryRaw.mockResolvedValue([
        {
          id: "approval-1",
          status: "PENDING",
          approver_id: "approver-1", // Assigned approver
          stage_order: 1,
          stage_name: "Manager Review",
        },
      ]);

      await expect(
        submissionService.approveSubmission(
          "sub-1",
          "wrong-user", // Not the assigned approver
          {},
        ),
      ).rejects.toThrow(ForbiddenError);
    });

    it("should throw ConflictError on concurrent approval (stage already acted upon)", async () => {
      const submission = createMockSubmission();
      (prisma.submission.findUnique as jest.Mock).mockResolvedValue(submission);

      // Stage already approved by another concurrent request
      txMock.$queryRaw.mockResolvedValue([
        {
          id: "approval-1",
          status: "APPROVED", // Already acted upon
          approver_id: "approver-1",
          stage_order: 1,
          stage_name: "Manager Review",
        },
      ]);

      await expect(submissionService.approveSubmission("sub-1", "approver-1", {})).rejects.toThrow(
        ConflictError,
      );
    });

    it("should throw ConflictError when submission status is not IN_REVIEW", async () => {
      const submission = createMockSubmission({ status: "COMPLETED" });
      (prisma.submission.findUnique as jest.Mock).mockResolvedValue(submission);

      await expect(submissionService.approveSubmission("sub-1", "approver-1", {})).rejects.toThrow(
        ConflictError,
      );
    });
  });

  // =========================================================================
  // Stage Progression (tested via approveSubmission)
  // =========================================================================
  describe("stage progression", () => {
    it("should advance to the next stage when current stage is approved", async () => {
      const submission = createMockSubmission();
      const updatedSubmission = createMockSubmission({
        currentStageOrder: 2,
        approvals: [
          { ...submission.approvals[0], status: "APPROVED" },
          { ...submission.approvals[1], status: "PENDING" },
        ],
      });

      (prisma.submission.findUnique as jest.Mock).mockResolvedValue(submission);

      txMock.$queryRaw.mockResolvedValue([
        {
          id: "approval-1",
          status: "PENDING",
          approver_id: "approver-1",
          stage_order: 1,
          stage_name: "Manager Review",
        },
      ]);
      txMock.approval.update.mockResolvedValue({});
      txMock.approvalLog.create.mockResolvedValue({});

      // progressSubmission finds next WAITING stage
      txMock.approval.findFirst.mockResolvedValue({
        id: "approval-2",
        stageOrder: 2,
        status: "WAITING",
      });
      txMock.submission.update.mockResolvedValue({});
      txMock.submission.findUnique.mockResolvedValue(updatedSubmission);

      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        firstName: "Bob",
        lastName: "Mgr",
      });
      mockEnqueueNotification.mockResolvedValue(undefined);

      const result = await submissionService.approveSubmission("sub-1", "approver-1", {});

      // Verify approval.update was called for both current stage APPROVED and next stage PENDING
      expect(txMock.approval.update).toHaveBeenCalledTimes(2);
      // Verify next stage approver was notified
      expect(mockEnqueueNotification).toHaveBeenCalledWith(
        expect.objectContaining({ type: "STAGE_PENDING" }),
      );
      expect(result.currentStageOrder).toBe(2);
    });

    it("should complete submission when last stage is approved", async () => {
      const submission = createMockSubmission({
        currentStageOrder: 2,
        approvals: [
          {
            id: "approval-1",
            status: "APPROVED",
            stageOrder: 1,
            stageName: "Manager Review",
            comment: null,
            actedAt: new Date(),
            approverId: "approver-1",
            approver: {
              id: "approver-1",
              firstName: "Bob",
              lastName: "Mgr",
              email: "bob@example.com",
            },
          },
          {
            id: "approval-2",
            status: "PENDING",
            stageOrder: 2,
            stageName: "HR Review",
            comment: null,
            actedAt: null,
            approverId: "approver-2",
            approver: {
              id: "approver-2",
              firstName: "Carol",
              lastName: "HR",
              email: "carol@example.com",
            },
          },
        ],
      });

      const completedSubmission = createMockSubmission({
        status: "COMPLETED",
        currentStageOrder: 2,
        approvals: [
          { ...submission.approvals[0], status: "APPROVED" },
          { ...submission.approvals[1], status: "APPROVED", actedAt: new Date() },
        ],
      });

      (prisma.submission.findUnique as jest.Mock).mockResolvedValue(submission);

      txMock.$queryRaw.mockResolvedValue([
        {
          id: "approval-2",
          status: "PENDING",
          approver_id: "approver-2",
          stage_order: 2,
          stage_name: "HR Review",
        },
      ]);
      txMock.approval.update.mockResolvedValue({});
      txMock.approvalLog.create.mockResolvedValue({});

      // progressSubmission finds NO next WAITING stage → completes
      txMock.approval.findFirst.mockResolvedValue(null);
      txMock.submission.update.mockResolvedValue({});
      txMock.submission.findUnique.mockResolvedValue(completedSubmission);

      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        firstName: "Carol",
        lastName: "HR",
      });
      mockEnqueueNotification.mockResolvedValue(undefined);

      const result = await submissionService.approveSubmission("sub-1", "approver-2", {
        comment: "All good",
      });

      // Verify submission was set to COMPLETED
      expect(txMock.submission.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { status: "COMPLETED" },
        }),
      );
      expect(result.status).toBe("COMPLETED");
      // Verify completion notification was sent
      expect(mockEnqueueNotification).toHaveBeenCalledWith(
        expect.objectContaining({ type: "SUBMISSION_COMPLETED" }),
      );
    });
  });
});
