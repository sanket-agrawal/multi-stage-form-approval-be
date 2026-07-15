import request from "supertest";
import bcrypt from "bcrypt";
import { createApp } from "../../src/app";
import {
  testPrisma,
  truncateTables,
  connectTestDb,
  disconnectTestDb,
} from "./helpers";

// ---------------------------------------------------------------------------
// Override modules for integration tests
// ---------------------------------------------------------------------------

// Override Prisma to use test DB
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

// Mock Redis for integration tests (avoid needing real Redis)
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

// Mock BullMQ (avoid needing real Redis for queues)
jest.mock("@/infra/bullmq", () => ({
  getQueue: () => ({
    add: jest.fn().mockResolvedValue({}),
    getJobCounts: jest.fn().mockResolvedValue({}),
  }),
  createWorker: jest.fn(),
  shutdownBullMQ: jest.fn(),
}));

// Mock notification queue
jest.mock("@/infra/notifications/notificationQueue", () => ({
  enqueueNotification: jest.fn().mockResolvedValue(undefined),
}));

// Mock email queue
jest.mock("@/infra/email/emailQueue", () => ({
  enqueueEmail: jest.fn().mockResolvedValue(undefined),
}));

// Mock env config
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
    RATE_LIMIT_MAX: 1000, // High limit for tests
    RESEND_FROM_EMAIL: "noreply@example.com",
    FRONTEND_URL: "http://localhost:3000",
  },
}));

// Mock logger to suppress output during tests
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
// Test suite
// ---------------------------------------------------------------------------

const app = createApp();

describe("Auth Integration Tests", () => {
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
  // Registration
  // =========================================================================
  describe("POST /api/v1/auth/register", () => {
    it("should register a new company and admin user", async () => {
      const res = await request(app)
        .post("/api/v1/auth/register")
        .send({
          companyName: "Acme Corp",
          companySlug: "acme-corp",
          adminName: "John Doe",
          adminEmail: "john@acme.com",
          password: "SecurePass123!",
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty("user");
      expect(res.body.data).toHaveProperty("tokens");
      expect(res.body.data.user.email).toBe("john@acme.com");
      expect(res.body.data.user.role).toBe("ADMIN");
      expect(res.body.data.user.companyName).toBe("Acme Corp");
      expect(res.body.data.tokens.accessToken).toBeDefined();
      expect(res.body.data.tokens.refreshToken).toBeDefined();

      // Verify user was created in the test DB
      const user = await testPrisma.user.findUnique({
        where: { email: "john@acme.com" },
      });
      expect(user).not.toBeNull();
      expect(user?.firstName).toBe("John");
    });

    it("should return 409 for duplicate email", async () => {
      // Register first user
      await request(app)
        .post("/api/v1/auth/register")
        .send({
          companyName: "First Corp",
          companySlug: "first-corp",
          adminName: "Jane Doe",
          adminEmail: "jane@example.com",
          password: "SecurePass123!",
        });

      // Try to register with the same email
      const res = await request(app)
        .post("/api/v1/auth/register")
        .send({
          companyName: "Second Corp",
          companySlug: "second-corp",
          adminName: "Jane Doe",
          adminEmail: "jane@example.com",
          password: "SecurePass123!",
        });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
    });
  });

  // =========================================================================
  // Login
  // =========================================================================
  describe("POST /api/v1/auth/login", () => {
    let registeredEmail: string;

    beforeEach(async () => {
      registeredEmail = "login-test@example.com";
      await request(app)
        .post("/api/v1/auth/register")
        .send({
          companyName: "Login Corp",
          companySlug: "login-corp",
          adminName: "Login User",
          adminEmail: registeredEmail,
          password: "CorrectPassword1!",
        });
    });

    it("should login with correct credentials", async () => {
      const res = await request(app)
        .post("/api/v1/auth/login")
        .send({
          email: registeredEmail,
          password: "CorrectPassword1!",
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.email).toBe(registeredEmail);
      expect(res.body.data.tokens.accessToken).toBeDefined();
    });

    it("should return 401 for wrong password", async () => {
      const res = await request(app)
        .post("/api/v1/auth/login")
        .send({
          email: registeredEmail,
          password: "WrongPassword!",
        });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it("should return 401 for non-existent email", async () => {
      const res = await request(app)
        .post("/api/v1/auth/login")
        .send({
          email: "nonexistent@example.com",
          password: "SomePassword!",
        });

      expect(res.status).toBe(401);
    });
  });

  // =========================================================================
  // Full Auth Flow: Register → Login → Refresh → Me → Logout
  // =========================================================================
  describe("Full auth flow", () => {
    it("should complete register → login → refresh → me → logout cycle", async () => {
      // 1. Register
      const registerRes = await request(app)
        .post("/api/v1/auth/register")
        .send({
          companyName: "Flow Corp",
          companySlug: "flow-corp",
          adminName: "Flow Admin",
          adminEmail: "flow@example.com",
          password: "FlowPassword123!",
        });

      expect(registerRes.status).toBe(201);
      const { accessToken, refreshToken } = registerRes.body.data.tokens;

      // 2. Get profile (me)
      const meRes = await request(app)
        .get("/api/v1/auth/me")
        .set("Authorization", `Bearer ${accessToken}`);

      expect(meRes.status).toBe(200);
      expect(meRes.body.data.email).toBe("flow@example.com");

      // 3. Refresh tokens
      const refreshRes = await request(app)
        .post("/api/v1/auth/refresh")
        .send({ refreshToken });

      expect(refreshRes.status).toBe(200);
      expect(refreshRes.body.data).toHaveProperty("accessToken");
      expect(refreshRes.body.data).toHaveProperty("refreshToken");

      const newAccessToken = refreshRes.body.data.accessToken;

      // 4. Use new token to access profile
      const meRes2 = await request(app)
        .get("/api/v1/auth/me")
        .set("Authorization", `Bearer ${newAccessToken}`);

      expect(meRes2.status).toBe(200);

      // 5. Logout
      const logoutRes = await request(app)
        .post("/api/v1/auth/logout")
        .set("Authorization", `Bearer ${newAccessToken}`)
        .send({ refreshToken: refreshRes.body.data.refreshToken });

      expect(logoutRes.status).toBe(200);
    });
  });

  // =========================================================================
  // Unauthorized access
  // =========================================================================
  describe("Protected endpoints without auth", () => {
    it("should return 401 when accessing protected endpoint without token", async () => {
      const res = await request(app).get("/api/v1/auth/me");

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it("should return 401 with invalid token", async () => {
      const res = await request(app)
        .get("/api/v1/auth/me")
        .set("Authorization", "Bearer invalid-token-here");

      expect(res.status).toBe(401);
    });
  });
});
