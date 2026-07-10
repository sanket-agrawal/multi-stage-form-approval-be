import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { prisma } from "@/infra/prisma";
import * as authService from "../auth.service";
import { ConflictError, UnauthorizedError } from "@/shared/middlewares/AppError";

const TEST_REFRESH_SECRET = "my_very_long_test_jwt_refresh_secret_that_is_at_least_32_characters_long";

// Mock env configuration
jest.mock("@/config", () => ({
  env: {
    JWT_SECRET: "my_very_long_test_jwt_secret_that_is_at_least_32_characters_long",
    JWT_REFRESH_SECRET: "my_very_long_test_jwt_refresh_secret_that_is_at_least_32_characters_long",
    JWT_EXPIRES_IN: "15m",
    JWT_REFRESH_EXPIRES_IN: "7d",
  },
}));

// Mock Prisma
const txMock = {
  company: {
    create: jest.fn(),
  },
  user: {
    create: jest.fn(),
  },
};

jest.mock("@/infra/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    company: {
      findUnique: jest.fn(),
    },
    $transaction: jest.fn().mockImplementation((cb) => cb(txMock)),
  },
}));

// Mock Redis
const redisMock = {
  set: jest.fn().mockResolvedValue("OK"),
  exists: jest.fn().mockResolvedValue(0),
};
jest.mock("@/infra/redis", () => ({
  getRedisClient: () => redisMock,
}));

describe("auth.service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("register", () => {
    const registerInput = {
      companyName: "Acme Corp",
      companySlug: "acme-corp",
      adminName: "John Doe",
      adminEmail: "john@example.com",
      password: "securepassword",
    };

    it("should register a company and admin user successfully", async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(null);
      (prisma.company.findUnique as jest.Mock).mockResolvedValue(null);
      
      const createdCompany = { id: "company-1", name: "Acme Corp", slug: "acme-corp" };
      const createdUser = {
        id: "user-1",
        email: "john@example.com",
        firstName: "John",
        lastName: "Doe",
        role: "ADMIN",
        companyId: "company-1",
      };

      txMock.company.create.mockResolvedValue(createdCompany);
      txMock.user.create.mockResolvedValue(createdUser);

      const result = await authService.register(registerInput);

      expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { email: "john@example.com" } });
      expect(prisma.company.findUnique).toHaveBeenCalledWith({ where: { slug: "acme-corp" } });
      expect(txMock.company.create).toHaveBeenCalled();
      expect(txMock.user.create).toHaveBeenCalled();
      expect(redisMock.set).toHaveBeenCalled();
      expect(result.user).toEqual({
        id: "user-1",
        email: "john@example.com",
        firstName: "John",
        lastName: "Doe",
        role: "ADMIN",
        companyId: "company-1",
        companyName: "Acme Corp",
        companySlug: "acme-corp",
      });
      expect(result.tokens).toHaveProperty("accessToken");
      expect(result.tokens).toHaveProperty("refreshToken");
    });

    it("should throw ConflictError if user email already exists", async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: "existing-user" });

      await expect(authService.register(registerInput)).rejects.toThrow(ConflictError);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("should throw ConflictError if company slug already exists", async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(null);
      (prisma.company.findUnique as jest.Mock).mockResolvedValue({ id: "existing-company" });

      await expect(authService.register(registerInput)).rejects.toThrow(ConflictError);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe("login", () => {
    const loginInput = {
      email: "john@example.com",
      password: "securepassword",
    };

    it("should log in active user with correct password", async () => {
      const passwordHash = await bcrypt.hash("securepassword", 10);
      const user = {
        id: "user-1",
        email: "john@example.com",
        passwordHash,
        firstName: "John",
        lastName: "Doe",
        role: "ADMIN",
        companyId: "company-1",
        isActive: true,
        company: {
          name: "Acme Corp",
          slug: "acme-corp",
        },
      };

      (prisma.user.findUnique as jest.Mock).mockResolvedValue(user);
      (prisma.user.update as jest.Mock).mockResolvedValue({ ...user, lastLoginAt: new Date() });

      const result = await authService.login(loginInput);

      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { email: "john@example.com" },
        include: { company: true },
      });
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: "user-1" },
        data: { lastLoginAt: expect.any(Date) },
      });
      expect(redisMock.set).toHaveBeenCalled();
      expect(result.user.email).toBe("john@example.com");
      expect(result.tokens).toHaveProperty("accessToken");
    });

    it("should throw UnauthorizedError if user is not found", async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(authService.login(loginInput)).rejects.toThrow(UnauthorizedError);
    });

    it("should throw UnauthorizedError if user is inactive", async () => {
      const user = {
        id: "user-1",
        isActive: false,
      };
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(user);

      await expect(authService.login(loginInput)).rejects.toThrow(UnauthorizedError);
    });

    it("should throw UnauthorizedError if password is incorrect", async () => {
      const passwordHash = await bcrypt.hash("correctpassword", 10);
      const user = {
        id: "user-1",
        email: "john@example.com",
        passwordHash,
        isActive: true,
        company: {
          name: "Acme Corp",
          slug: "acme-corp",
        },
      };
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(user);

      await expect(authService.login(loginInput)).rejects.toThrow(UnauthorizedError);
    });
  });

  describe("refreshTokens", () => {
    it("should issue a new token pair if refresh token is valid and not blacklisted", async () => {
      const payload = { userId: "user-1", companyId: "company-1", role: "ADMIN" };
      const refreshToken = jwt.sign(payload, TEST_REFRESH_SECRET, { expiresIn: "7d" });

      (redisMock.exists as jest.Mock).mockResolvedValue(0); // Not blacklisted
      (prisma.user.findFirst as jest.Mock).mockResolvedValue({ id: "user-1", isActive: true });

      const tokens = await authService.refreshTokens(refreshToken);

      expect(redisMock.exists).toHaveBeenCalled();
      expect(redisMock.set).toHaveBeenCalled(); // To set new refresh token and blacklist old
      expect(tokens).toHaveProperty("accessToken");
      expect(tokens).toHaveProperty("refreshToken");
    });

    it("should throw UnauthorizedError if refresh token signature is invalid", async () => {
      const refreshToken = "invalid-token";

      await expect(authService.refreshTokens(refreshToken)).rejects.toThrow(UnauthorizedError);
    });

    it("should throw UnauthorizedError if refresh token is blacklisted", async () => {
      const payload = { userId: "user-1", companyId: "company-1", role: "ADMIN" };
      const refreshToken = jwt.sign(payload, TEST_REFRESH_SECRET, { expiresIn: "7d" });

      (redisMock.exists as jest.Mock).mockResolvedValue(1); // Blacklisted!

      await expect(authService.refreshTokens(refreshToken)).rejects.toThrow(UnauthorizedError);
    });

    it("should throw UnauthorizedError if user is not found or inactive", async () => {
      const payload = { userId: "user-1", companyId: "company-1", role: "ADMIN" };
      const refreshToken = jwt.sign(payload, TEST_REFRESH_SECRET, { expiresIn: "7d" });

      (redisMock.exists as jest.Mock).mockResolvedValue(0);
      (prisma.user.findFirst as jest.Mock).mockResolvedValue(null); // User not found

      await expect(authService.refreshTokens(refreshToken)).rejects.toThrow(UnauthorizedError);
    });
  });

  describe("logout", () => {
    it("should blacklist the refresh token", async () => {
      const payload = { userId: "user-1", companyId: "company-1", role: "ADMIN" };
      const refreshToken = jwt.sign(payload, TEST_REFRESH_SECRET, { expiresIn: "7d" });

      await authService.logout(refreshToken);

      expect(redisMock.set).toHaveBeenCalledWith(
        expect.stringContaining("blacklist:"),
        "1",
        "EX",
        expect.any(Number)
      );
    });
  });

  describe("getMe", () => {
    it("should return the user details scoped to companyId", async () => {
      const user = {
        id: "user-1",
        email: "john@example.com",
        firstName: "John",
        lastName: "Doe",
        role: "ADMIN",
        companyId: "company-1",
        company: {
          name: "Acme Corp",
          slug: "acme-corp",
        },
      };

      (prisma.user.findFirst as jest.Mock).mockResolvedValue(user);

      const result = await authService.getMe("user-1", "company-1");

      expect(prisma.user.findFirst).toHaveBeenCalledWith({
        where: {
          id: "user-1",
          companyId: "company-1",
          isActive: true,
        },
        include: { company: true },
      });
      expect(result.id).toBe("user-1");
    });

    it("should throw UnauthorizedError if user is not found", async () => {
      (prisma.user.findFirst as jest.Mock).mockResolvedValue(null);

      await expect(authService.getMe("user-1", "company-1")).rejects.toThrow(UnauthorizedError);
    });
  });
});
