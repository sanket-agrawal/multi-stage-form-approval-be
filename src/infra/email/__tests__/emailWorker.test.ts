import { startEmailWorker } from "../emailWorker";

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------
const mockOn = jest.fn();

jest.mock("@/infra/bullmq", () => ({
  createWorker: jest.fn().mockImplementation(() => ({
    on: (...args: any[]) => mockOn(...args),
  })),
}));

jest.mock("@/infra/email/resend", () => ({
  sendResendMail: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@/shared/utils/logger", () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

describe("emailWorker", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("startEmailWorker", () => {
    it("should create a worker for the email queue", () => {
      const { createWorker } = jest.requireMock("@/infra/bullmq") as {
        createWorker: jest.Mock;
      };

      startEmailWorker();

      expect(createWorker).toHaveBeenCalledWith(
        "email",
        expect.any(Function),
        3, // concurrency
      );
    });

    it("should register a 'failed' event handler for dead-letter logging", () => {
      startEmailWorker();

      expect(mockOn).toHaveBeenCalledWith("failed", expect.any(Function));
    });

    it("should process jobs by calling sendResendMail", async () => {
      const { createWorker } = jest.requireMock("@/infra/bullmq") as {
        createWorker: jest.Mock;
      };
      const { sendResendMail } = jest.requireMock("@/infra/email/resend") as {
        sendResendMail: jest.Mock;
      };

      startEmailWorker();

      // Extract the processor function passed to createWorker
      const processorFn = createWorker.mock.calls[0][1] as (job: unknown) => Promise<void>;

      const mockJob = {
        id: "job-1",
        data: {
          to: "user@example.com",
          subject: "Test",
          html: "<p>Test</p>",
          text: "Test plain text",
          from: "noreply@company.com",
        },
        attemptsMade: 0,
      };

      await processorFn(mockJob);

      expect(sendResendMail).toHaveBeenCalledWith({
        to: "user@example.com",
        subject: "Test",
        html: "<p>Test</p>",
        text: "Test plain text",
        from: "noreply@company.com",
      });
    });

    it("should log dead-letter when all retries are exhausted", () => {
      const { logger } = jest.requireMock("@/shared/utils/logger") as {
        logger: { error: jest.Mock };
      };

      startEmailWorker();

      // Extract the 'failed' handler
      const failedHandler = mockOn.mock.calls.find(
        (call: [string, (...args: unknown[]) => void]) => call[0] === "failed",
      )?.[1] as (
        job:
          | {
              id: string;
              data: { to: string; subject: string };
              attemptsMade: number;
              opts: { attempts?: number };
            }
          | undefined,
        err: Error,
      ) => void;

      expect(failedHandler).toBeDefined();

      // Simulate final failure (attemptsMade >= opts.attempts)
      const mockJob = {
        id: "job-dead",
        data: { to: "user@example.com", subject: "Failed email" },
        attemptsMade: 3,
        opts: { attempts: 3 },
      };

      failedHandler(mockJob, new Error("SMTP timeout"));

      expect(logger.error).toHaveBeenCalledWith(
        "📭 Email job moved to dead letter",
        expect.objectContaining({
          jobId: "job-dead",
          to: "user@example.com",
          subject: "Failed email",
          error: "SMTP timeout",
        }),
      );
    });

    it("should NOT log dead-letter for intermediate retries", () => {
      const { logger } = jest.requireMock("@/shared/utils/logger") as {
        logger: { error: jest.Mock };
      };

      startEmailWorker();

      const failedHandler = mockOn.mock.calls.find(
        (call: [string, (...args: unknown[]) => void]) => call[0] === "failed",
      )?.[1] as (
        job:
          | {
              id: string;
              data: { to: string; subject: string };
              attemptsMade: number;
              opts: { attempts?: number };
            }
          | undefined,
        err: Error,
      ) => void;

      // Simulate intermediate failure (attempt 1 of 3)
      const mockJob = {
        id: "job-retry",
        data: { to: "user@example.com", subject: "Retrying" },
        attemptsMade: 1,
        opts: { attempts: 3 },
      };

      failedHandler(mockJob, new Error("Temporary error"));

      // Should NOT log dead letter for intermediate retry
      expect(logger.error).not.toHaveBeenCalledWith(
        "📭 Email job moved to dead letter",
        expect.any(Object),
      );
    });
  });
});
