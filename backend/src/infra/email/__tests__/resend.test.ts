import { sendResendMail, type ResendMailOptions } from "../resend";

// ---------------------------------------------------------------------------
// Mock Resend SDK
// ---------------------------------------------------------------------------
const mockSend = jest.fn();

jest.mock("resend", () => ({
  Resend: jest.fn().mockImplementation(() => ({
    emails: {
      send: mockSend,
    },
  })),
}));

// Mock logger
jest.mock("@/shared/utils/logger", () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

describe("resend", () => {
  const baseOptions: ResendMailOptions = {
    to: "user@example.com",
    subject: "Test Subject",
    html: "<p>Hello</p>",
    text: "Hello",
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("sendResendMail", () => {
    it("should log email to console when RESEND_API_KEY is not set", async () => {
      // Ensure no API key is set
      delete process.env["RESEND_API_KEY"];

      // Force re-import to pick up missing API key — we need a fresh module
      jest.resetModules();
      jest.mock("resend", () => ({
        Resend: jest.fn().mockImplementation(() => ({
          emails: { send: mockSend },
        })),
      }));
      jest.mock("@/shared/utils/logger", () => ({
        logger: {
          info: jest.fn(),
          warn: jest.fn(),
          error: jest.fn(),
          debug: jest.fn(),
        },
      }));

      const freshModule = await import("../resend");
      await freshModule.sendResendMail(baseOptions);

      // Should NOT call the Resend SDK
      expect(mockSend).not.toHaveBeenCalled();
    });

    it("should send email via Resend SDK when API key is set", async () => {
      process.env["RESEND_API_KEY"] = "re_test_key_123";

      // Force fresh import
      jest.resetModules();
      const freshSend = jest.fn().mockResolvedValue({
        data: { id: "email-123" },
        error: null,
      });
      jest.mock("resend", () => ({
        Resend: jest.fn().mockImplementation(() => ({
          emails: { send: freshSend },
        })),
      }));
      jest.mock("@/shared/utils/logger", () => ({
        logger: {
          info: jest.fn(),
          warn: jest.fn(),
          error: jest.fn(),
          debug: jest.fn(),
        },
      }));

      const freshModule = await import("../resend");
      await freshModule.sendResendMail(baseOptions);

      expect(freshSend).toHaveBeenCalledWith(
        expect.objectContaining({
          to: ["user@example.com"],
          subject: "Test Subject",
          html: "<p>Hello</p>",
          text: "Hello",
        }),
      );

      delete process.env["RESEND_API_KEY"];
    });

    it("should throw when Resend API returns an error", async () => {
      process.env["RESEND_API_KEY"] = "re_test_key_456";

      jest.resetModules();
      const freshSend = jest.fn().mockResolvedValue({
        data: null,
        error: { message: "Rate limit exceeded", statusCode: 429, name: "rate_limit" },
      });
      jest.mock("resend", () => ({
        Resend: jest.fn().mockImplementation(() => ({
          emails: { send: freshSend },
        })),
      }));
      jest.mock("@/shared/utils/logger", () => ({
        logger: {
          info: jest.fn(),
          warn: jest.fn(),
          error: jest.fn(),
          debug: jest.fn(),
        },
      }));

      const freshModule = await import("../resend");

      await expect(freshModule.sendResendMail(baseOptions)).rejects.toThrow(
        "Resend error: Rate limit exceeded",
      );

      delete process.env["RESEND_API_KEY"];
    });

    it("should use custom from address when provided", async () => {
      process.env["RESEND_API_KEY"] = "re_test_key_789";

      jest.resetModules();
      const freshSend = jest.fn().mockResolvedValue({
        data: { id: "email-456" },
        error: null,
      });
      jest.mock("resend", () => ({
        Resend: jest.fn().mockImplementation(() => ({
          emails: { send: freshSend },
        })),
      }));
      jest.mock("@/shared/utils/logger", () => ({
        logger: {
          info: jest.fn(),
          warn: jest.fn(),
          error: jest.fn(),
          debug: jest.fn(),
        },
      }));

      const freshModule = await import("../resend");
      await freshModule.sendResendMail({
        ...baseOptions,
        from: "custom@company.com",
      });

      expect(freshSend).toHaveBeenCalledWith(
        expect.objectContaining({
          from: "custom@company.com",
        }),
      );

      delete process.env["RESEND_API_KEY"];
    });

    it("should handle array of recipients", async () => {
      process.env["RESEND_API_KEY"] = "re_test_key_multi";

      jest.resetModules();
      const freshSend = jest.fn().mockResolvedValue({
        data: { id: "email-789" },
        error: null,
      });
      jest.mock("resend", () => ({
        Resend: jest.fn().mockImplementation(() => ({
          emails: { send: freshSend },
        })),
      }));
      jest.mock("@/shared/utils/logger", () => ({
        logger: {
          info: jest.fn(),
          warn: jest.fn(),
          error: jest.fn(),
          debug: jest.fn(),
        },
      }));

      const freshModule = await import("../resend");
      await freshModule.sendResendMail({
        ...baseOptions,
        to: ["a@example.com", "b@example.com"],
      });

      expect(freshSend).toHaveBeenCalledWith(
        expect.objectContaining({
          to: ["a@example.com", "b@example.com"],
        }),
      );

      delete process.env["RESEND_API_KEY"];
    });
  });
});
