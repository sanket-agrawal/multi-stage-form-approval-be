import request from "supertest";
import { createApp } from "../../src/app";
import {
  testPrisma,
  truncateTables,
  connectTestDb,
  disconnectTestDb,
} from "./helpers";

// ---------------------------------------------------------------------------
// Override modules (same as auth integration tests)
// ---------------------------------------------------------------------------

jest.mock("@/infra/prisma", () => ({
  prisma: (() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { PrismaClient } = require("@prisma/client");
    return new PrismaClient({
      datasources: {
        db: { url: process.env["DATABASE_URL_TEST"] },
      },
    });
  })(),
  connectDatabase: jest.fn(),
  disconnectDatabase: jest.fn(),
}));

const redisMock = {
  set: jest.fn().mockResolvedValue("OK"),
  get: jest.fn().mockResolvedValue(null),
  exists: jest.fn().mockResolvedValue(0),
  del: jest.fn().mockResolvedValue(1),
  ping: jest.fn().mockResolvedValue("PONG"),
};
jest.mock("@/infra/redis", () => ({
  getRedisClient: () => redisMock,
  disconnectRedis: jest.fn(),
}));

jest.mock("@/infra/bullmq", () => ({
  getQueue: () => ({
    add: jest.fn().mockResolvedValue({}),
    getJobCounts: jest.fn().mockResolvedValue({}),
  }),
  createWorker: jest.fn(),
  shutdownBullMQ: jest.fn(),
}));

jest.mock("@/infra/notifications/notificationQueue", () => ({
  enqueueNotification: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@/infra/email/emailQueue", () => ({
  enqueueEmail: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@/config", () => ({
  env: {
    NODE_ENV: "test",
    PORT: 4000,
    HOST: "0.0.0.0",
    DATABASE_URL: process.env["DATABASE_URL_TEST"],
    REDIS_HOST: "localhost",
    REDIS_PORT: 6379,
    JWT_SECRET: "test_jwt_secret_that_is_at_least_32_characters_long_for_signing",
    JWT_REFRESH_SECRET: "test_jwt_refresh_secret_that_is_at_least_32_characters_for_refreshing",
    JWT_EXPIRES_IN: "15m",
    JWT_REFRESH_EXPIRES_IN: "7d",
    CORS_ORIGINS: ["http://localhost:3000"],
    LOG_LEVEL: "error",
    RATE_LIMIT_WINDOW_MS: 15 * 60 * 1000,
    RATE_LIMIT_MAX: 1000,
    RESEND_FROM_EMAIL: "noreply@example.com",
    FRONTEND_URL: "http://localhost:3000",
  },
}));

jest.mock("@/shared/utils/logger", () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    log: jest.fn(),
  },
  morganStream: { write: jest.fn() },
}));

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

const app = createApp();

interface AuthContext {
  accessToken: string;
  refreshToken: string;
  userId: string;
  companyId: string;
}

/**
 * Register a company and return auth context.
 */
async function registerCompany(
  companyName: string,
  slug: string,
  email: string,
): Promise<AuthContext> {
  const res = await request(app)
    .post("/api/v1/auth/register")
    .send({
      companyName,
      companySlug: slug,
      adminName: "Admin User",
      adminEmail: email,
      password: "SecurePass123!",
    });

  return {
    accessToken: res.body.data.tokens.accessToken,
    refreshToken: res.body.data.tokens.refreshToken,
    userId: res.body.data.user.id,
    companyId: res.body.data.user.companyId,
  };
}

/**
 * Create a form via API and return formId.
 */
async function createForm(
  auth: AuthContext,
  title = "Test Form",
): Promise<string> {
  const res = await request(app)
    .post("/api/v1/forms")
    .set("Authorization", `Bearer ${auth.accessToken}`)
    .send({
      title,
      description: "A test form",
      fields: [
        { label: "Reason", type: "text", required: true, order: 1 },
      ],
      stages: [
        { name: "Manager Review", order: 1, approverId: auth.userId },
      ],
    });

  return res.body.data.id;
}

// ---------------------------------------------------------------------------
// Test suite
// ---------------------------------------------------------------------------

describe("Submission Integration Tests", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await disconnectTestDb();
  });

  beforeEach(async () => {
    await truncateTables();
    jest.clearAllMocks();
  });

  // =========================================================================
  // Form Create → Publish → Submit → Approve
  // =========================================================================
  describe("Full submission flow", () => {
    it("should create form → publish → submit → approve → complete", async () => {
      // 1. Register company
      const auth = await registerCompany("Flow Corp", "flow-corp", "admin@flow.com");

      // 2. Create form
      const formId = await createForm(auth);
      expect(formId).toBeDefined();

      // 3. Verify form is DRAFT
      const getFormRes = await request(app)
        .get(`/api/v1/forms/${formId}`)
        .set("Authorization", `Bearer ${auth.accessToken}`);

      expect(getFormRes.status).toBe(200);
      expect(getFormRes.body.data.status).toBe("DRAFT");

      // 4. Publish form
      const publishRes = await request(app)
        .post(`/api/v1/forms/${formId}/publish`)
        .set("Authorization", `Bearer ${auth.accessToken}`);

      expect(publishRes.status).toBe(200);
      expect(publishRes.body.data.status).toBe("PUBLISHED");

      // 5. Submit form
      const submitRes = await request(app)
        .post("/api/v1/submissions")
        .set("Authorization", `Bearer ${auth.accessToken}`)
        .send({
          formId,
          data: { [publishRes.body.data.schema.fields[0].id]: "Taking a vacation" },
        });

      expect(submitRes.status).toBe(201);
      expect(submitRes.body.data.status).toBe("IN_REVIEW");

      const submissionId = submitRes.body.data.id;

      // 6. Approve submission (user is the approver in this case)
      const approveRes = await request(app)
        .post(`/api/v1/submissions/${submissionId}/approve`)
        .set("Authorization", `Bearer ${auth.accessToken}`)
        .send({ comment: "Approved!" });

      expect(approveRes.status).toBe(200);
      expect(approveRes.body.data.status).toBe("COMPLETED");

      // 7. Get submission detail
      const detailRes = await request(app)
        .get(`/api/v1/submissions/${submissionId}`)
        .set("Authorization", `Bearer ${auth.accessToken}`);

      expect(detailRes.status).toBe(200);
      expect(detailRes.body.data.status).toBe("COMPLETED");

      // 8. Get audit trail
      const auditRes = await request(app)
        .get(`/api/v1/submissions/${submissionId}/audit`)
        .set("Authorization", `Bearer ${auth.accessToken}`);

      expect(auditRes.status).toBe(200);
      expect(auditRes.body.data.timeline.length).toBeGreaterThanOrEqual(2);
    });
  });

  // =========================================================================
  // Company isolation
  // =========================================================================
  describe("Company isolation", () => {
    it("should prevent user from company A from accessing company B data", async () => {
      // Register two separate companies
      const companyA = await registerCompany("Company A", "company-a", "admin@a.com");
      const companyB = await registerCompany("Company B", "company-b", "admin@b.com");

      // Create and publish a form in Company A
      const formIdA = await createForm(companyA, "Company A Form");

      const publishRes = await request(app)
        .post(`/api/v1/forms/${formIdA}/publish`)
        .set("Authorization", `Bearer ${companyA.accessToken}`);

      expect(publishRes.status).toBe(200);

      // Submit in Company A
      const submitRes = await request(app)
        .post("/api/v1/submissions")
        .set("Authorization", `Bearer ${companyA.accessToken}`)
        .send({
          formId: formIdA,
          data: { [publishRes.body.data.schema.fields[0].id]: "Test data" },
        });

      expect(submitRes.status).toBe(201);
      const submissionIdA = submitRes.body.data.id;

      // Company B user should NOT be able to access Company A's submission
      const accessRes = await request(app)
        .get(`/api/v1/submissions/${submissionIdA}`)
        .set("Authorization", `Bearer ${companyB.accessToken}`);

      expect(accessRes.status).toBe(404);

      // Company B user should NOT see Company A's forms
      const formsRes = await request(app)
        .get("/api/v1/forms")
        .set("Authorization", `Bearer ${companyB.accessToken}`);

      expect(formsRes.status).toBe(200);
      // Company B should see 0 forms
      const companyBForms = formsRes.body.data.forms ?? formsRes.body.data;
      if (Array.isArray(companyBForms)) {
        const companyAFormIds = companyBForms
          .filter((f: { id: string }) => f.id === formIdA);
        expect(companyAFormIds.length).toBe(0);
      }
    });

    it("should prevent user from company B from approving company A submission", async () => {
      const companyA = await registerCompany("Corp A", "corp-a", "a@corp.com");
      const companyB = await registerCompany("Corp B", "corp-b", "b@corp.com");

      // Create, publish, and submit in Company A
      const formId = await createForm(companyA, "Corp A Form");

      await request(app)
        .post(`/api/v1/forms/${formId}/publish`)
        .set("Authorization", `Bearer ${companyA.accessToken}`);

      const getFormRes = await request(app)
        .get(`/api/v1/forms/${formId}`)
        .set("Authorization", `Bearer ${companyA.accessToken}`);

      const submitRes = await request(app)
        .post("/api/v1/submissions")
        .set("Authorization", `Bearer ${companyA.accessToken}`)
        .send({
          formId,
          data: { [getFormRes.body.data.schema.fields[0].id]: "Data" },
        });

      const submissionId = submitRes.body.data.id;

      // Company B user tries to approve — should fail
      const approveRes = await request(app)
        .post(`/api/v1/submissions/${submissionId}/approve`)
        .set("Authorization", `Bearer ${companyB.accessToken}`)
        .send({});

      // Should be 404 (submission not found in company B's scope) or 403
      expect([403, 404]).toContain(approveRes.status);
    });
  });

  // =========================================================================
  // API Response Shape
  // =========================================================================
  describe("API Response shape", () => {
    it("should return consistent apiResponse shape on success", async () => {
      const auth = await registerCompany("Shape Corp", "shape-corp", "shape@corp.com");

      const res = await request(app)
        .get("/api/v1/auth/me")
        .set("Authorization", `Bearer ${auth.accessToken}`);

      expect(res.body).toHaveProperty("success", true);
      expect(res.body).toHaveProperty("statusCode", 200);
      expect(res.body).toHaveProperty("message");
      expect(res.body).toHaveProperty("data");
    });

    it("should return consistent apiResponse shape on error", async () => {
      const res = await request(app).get("/api/v1/auth/me");

      expect(res.body).toHaveProperty("success", false);
      expect(res.body).toHaveProperty("statusCode", 401);
      expect(res.body).toHaveProperty("message");
    });
  });
});
