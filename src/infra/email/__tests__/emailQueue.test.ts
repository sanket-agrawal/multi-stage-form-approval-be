import { enqueueEmail, EMAIL_QUEUE_NAME, type EmailJobData } from "../emailQueue";

// ---------------------------------------------------------------------------
// Mock BullMQ queue
// ---------------------------------------------------------------------------
const mockAdd = jest.fn().mockResolvedValue({ id: "job-123" });

jest.mock("@/infra/bullmq", () => ({
  getQueue: jest.fn().mockReturnValue({
    add: (...args: any[]) => mockAdd(...args),
  }),
}));

jest.mock("@/shared/utils/logger", () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

describe("emailQueue", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("EMAIL_QUEUE_NAME", () => {
    it("should be 'email'", () => {
      expect(EMAIL_QUEUE_NAME).toBe("email");
    });
  });

  describe("enqueueEmail", () => {
    const emailData: EmailJobData = {
      to: "user@example.com",
      subject: "Welcome",
      html: "<h1>Hello</h1>",
      text: "Hello",
    };

    it("should add a job to the email queue with correct name and data", async () => {
      await enqueueEmail(emailData);

      expect(mockAdd).toHaveBeenCalledWith(
        "send-email",
        emailData,
        expect.objectContaining({
          attempts: 3,
          backoff: {
            type: "exponential",
            delay: 1000,
          },
        }),
      );
    });

    it("should handle single recipient string", async () => {
      await enqueueEmail({
        to: "single@example.com",
        subject: "Test",
        html: "<p>Test</p>",
      });

      expect(mockAdd).toHaveBeenCalledWith(
        "send-email",
        expect.objectContaining({
          to: "single@example.com",
        }),
        expect.any(Object),
      );
    });

    it("should handle array of recipients", async () => {
      await enqueueEmail({
        to: ["a@example.com", "b@example.com"],
        subject: "Broadcast",
        html: "<p>Hi all</p>",
      });

      expect(mockAdd).toHaveBeenCalledWith(
        "send-email",
        expect.objectContaining({
          to: ["a@example.com", "b@example.com"],
        }),
        expect.any(Object),
      );
    });

    it("should include optional from field when provided", async () => {
      await enqueueEmail({
        ...emailData,
        from: "custom@company.com",
      });

      expect(mockAdd).toHaveBeenCalledWith(
        "send-email",
        expect.objectContaining({
          from: "custom@company.com",
        }),
        expect.any(Object),
      );
    });

    it("should propagate errors from the queue", async () => {
      mockAdd.mockRejectedValueOnce(new Error("Redis connection failed"));

      await expect(enqueueEmail(emailData)).rejects.toThrow("Redis connection failed");
    });
  });
});
