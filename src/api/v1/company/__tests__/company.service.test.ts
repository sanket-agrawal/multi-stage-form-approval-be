import jwt from "jsonwebtoken";
import { prisma } from "@/infra/prisma";
import { enqueueEmail } from "@/infra/email/emailQueue";
import * as companyService from "../company.service";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  PaymentRequiredError,
} from "@/shared/middlewares/AppError";

const TEST_SECRET = "my_very_long_test_jwt_secret_that_is_at_least_32_characters_long";

// Mock env configuration
jest.mock("@/config", () => ({
  env: {
    JWT_SECRET: "my_very_long_test_jwt_secret_that_is_at_least_32_characters_long",
    FRONTEND_URL: "http://localhost:3000",
  },
}));

// Mock Email queue
jest.mock("@/infra/email/emailQueue", () => ({
  enqueueEmail: jest.fn().mockResolvedValue(undefined),
}));

// Mock Prisma
const txMock = {
  user: {
    create: jest.fn(),
  },
  invite: {
    update: jest.fn(),
  },
};

jest.mock("@/infra/prisma", () => ({
  prisma: {
    company: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    subscription: {
      findUnique: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
    invite: {
      findFirst: jest.fn(),
      create: jest.fn(),
      findUnique: jest.fn(),
    },
    $transaction: jest.fn().mockImplementation((cb) => cb(txMock)),
  },
}));

// Mock Redis
const redisMock = {
  set: jest.fn().mockResolvedValue("OK"),
  get: jest.fn(),
  del: jest.fn().mockResolvedValue(1),
};
jest.mock("@/infra/redis", () => ({
  getRedisClient: () => redisMock,
}));

describe("company.service", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("getCompany", () => {
    it("should retrieve company and return details", async () => {
      const company = {
        id: "comp-1",
        name: "Acme",
        slug: "acme",
        logo: null,
        domain: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        subscription: { plan: "FREE", status: "ACTIVE" },
      };

      (prisma.company.findUnique as jest.Mock).mockResolvedValue(company);

      const result = await companyService.getCompany("comp-1");

      expect(prisma.company.findUnique).toHaveBeenCalledWith({
        where: { id: "comp-1" },
        include: { subscription: true },
      });
      expect(result.id).toBe("comp-1");
      expect(result.subscription?.plan).toBe("FREE");
    });

    it("should throw NotFoundError if company doesn't exist", async () => {
      (prisma.company.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(companyService.getCompany("comp-2")).rejects.toThrow(NotFoundError);
    });
  });

  describe("updateCompany", () => {
    it("should update company successfully if not setting custom domain", async () => {
      const company = {
        id: "comp-1",
        name: "New Acme",
        slug: "acme",
        logo: "logo-url",
        domain: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        subscription: null,
      };

      (prisma.company.update as jest.Mock).mockResolvedValue(company);

      const result = await companyService.updateCompany("comp-1", {
        name: "New Acme",
        logoUrl: "logo-url",
      });

      expect(prisma.company.update).toHaveBeenCalled();
      expect(result.name).toBe("New Acme");
    });

    it("should throw PaymentRequiredError if trying to set custom domain on FREE plan", async () => {
      (prisma.subscription.findUnique as jest.Mock).mockResolvedValue({ plan: "FREE" });

      await expect(
        companyService.updateCompany("comp-1", { customEmailDomain: "acme.com" }),
      ).rejects.toThrow(PaymentRequiredError);
    });

    it("should allow setting custom domain on paid plan", async () => {
      (prisma.subscription.findUnique as jest.Mock).mockResolvedValue({ plan: "STARTER" });
      const company = {
        id: "comp-1",
        name: "Acme",
        slug: "acme",
        logo: null,
        domain: "acme.com",
        createdAt: new Date(),
        updatedAt: new Date(),
        subscription: { plan: "STARTER", status: "ACTIVE" },
      };
      (prisma.company.update as jest.Mock).mockResolvedValue(company);

      const result = await companyService.updateCompany("comp-1", {
        customEmailDomain: "acme.com",
      });

      expect(result.domain).toBe("acme.com");
    });
  });

  describe("inviteMember", () => {
    it("should successfully invite user and enqueue email", async () => {
      (prisma.user.findFirst as jest.Mock).mockResolvedValue(null);
      (prisma.invite.findFirst as jest.Mock).mockResolvedValue(null);
      (prisma.company.findUnique as jest.Mock).mockResolvedValue({ name: "Acme" });
      (prisma.invite.create as jest.Mock).mockResolvedValue({
        id: "invite-1",
        email: "member@example.com",
        role: "MEMBER",
        status: "PENDING",
        expiresAt: new Date(),
        createdAt: new Date(),
      });

      const result = await companyService.inviteMember("comp-1", "admin@acme.com", {
        email: "member@example.com",
        role: "MEMBER",
        firstName: "Jane",
        lastName: "Doe",
      });

      expect(redisMock.set).toHaveBeenCalled();
      expect(enqueueEmail).toHaveBeenCalled();
      expect(result.email).toBe("member@example.com");
    });

    it("should throw ConflictError if user is already a member", async () => {
      (prisma.user.findFirst as jest.Mock).mockResolvedValue({ id: "user-1" });

      await expect(
        companyService.inviteMember("comp-1", "admin@acme.com", {
          email: "member@example.com",
          role: "MEMBER",
          firstName: "Jane",
          lastName: "Doe",
        }),
      ).rejects.toThrow(ConflictError);
    });

    it("should throw ConflictError if user already has a pending invitation", async () => {
      (prisma.user.findFirst as jest.Mock).mockResolvedValue(null);
      (prisma.invite.findFirst as jest.Mock).mockResolvedValue({ id: "invite-existing" });

      await expect(
        companyService.inviteMember("comp-1", "admin@acme.com", {
          email: "member@example.com",
          role: "MEMBER",
          firstName: "Jane",
          lastName: "Doe",
        }),
      ).rejects.toThrow(ConflictError);
    });
  });

  describe("acceptInvite", () => {
    it("should successfully accept invite and create user in a transaction", async () => {
      const payload = {
        companyId: "comp-1",
        email: "jane@acme.com",
        role: "MEMBER",
        type: "invite",
      };
      const token = jwt.sign(payload, TEST_SECRET, { expiresIn: "48h" });

      (redisMock.get as jest.Mock).mockResolvedValue(JSON.stringify(payload));
      (prisma.invite.findUnique as jest.Mock).mockResolvedValue({
        id: "invite-1",
        email: "jane@acme.com",
        status: "PENDING",
        company: { name: "Acme" },
      });
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(null);

      const createdUser = {
        id: "user-new",
        email: "jane@acme.com",
        firstName: "Jane",
        lastName: "Doe",
        role: "MEMBER",
        companyId: "comp-1",
      };
      txMock.user.create.mockResolvedValue(createdUser);

      const result = await companyService.acceptInvite({
        token,
        password: "new-password-123",
        firstName: "Jane",
        lastName: "Doe",
      });

      expect(prisma.$transaction).toHaveBeenCalled();
      expect(redisMock.del).toHaveBeenCalled();
      expect(result.user.id).toBe("user-new");
    });

    it("should throw BadRequestError if token has expired", async () => {
      const payload = {
        companyId: "comp-1",
        email: "jane@acme.com",
        role: "MEMBER",
        type: "invite",
      };
      const token = jwt.sign(payload, TEST_SECRET, { expiresIn: "-1h" });

      await expect(
        companyService.acceptInvite({
          token,
          password: "new-password-123",
          firstName: "Jane",
          lastName: "Doe",
        }),
      ).rejects.toThrow(BadRequestError);
    });

    it("should throw BadRequestError if token is revoked (not in Redis)", async () => {
      const payload = {
        companyId: "comp-1",
        email: "jane@acme.com",
        role: "MEMBER",
        type: "invite",
      };
      const token = jwt.sign(payload, TEST_SECRET, { expiresIn: "48h" });

      (redisMock.get as jest.Mock).mockResolvedValue(null); // Revoked

      await expect(
        companyService.acceptInvite({
          token,
          password: "new-password-123",
          firstName: "Jane",
          lastName: "Doe",
        }),
      ).rejects.toThrow(BadRequestError);
    });

    it("should throw ConflictError if invitation already accepted", async () => {
      const payload = {
        companyId: "comp-1",
        email: "jane@acme.com",
        role: "MEMBER",
        type: "invite",
      };
      const token = jwt.sign(payload, TEST_SECRET, { expiresIn: "48h" });

      (redisMock.get as jest.Mock).mockResolvedValue(JSON.stringify(payload));
      (prisma.invite.findUnique as jest.Mock).mockResolvedValue({
        id: "invite-1",
        email: "jane@acme.com",
        status: "ACCEPTED", // Already accepted
        company: { name: "Acme" },
      });

      await expect(
        companyService.acceptInvite({
          token,
          password: "new-password-123",
          firstName: "Jane",
          lastName: "Doe",
        }),
      ).rejects.toThrow(ConflictError);
    });
  });

  describe("getMembers", () => {
    it("should list active members with pagination", async () => {
      const members = [{ id: "user-1", email: "alice@acme.com" }];
      (prisma.user.findMany as jest.Mock).mockResolvedValue(members);
      (prisma.user.count as jest.Mock).mockResolvedValue(1);

      const result = await companyService.getMembers("comp-1", 1, 10);

      expect(prisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { companyId: "comp-1", isActive: true },
          skip: 0,
          take: 10,
        }),
      );
      expect(result.members).toEqual(members);
      expect(result.total).toBe(1);
    });
  });

  describe("updateMemberRole", () => {
    it("should update role of active member in company", async () => {
      const targetUser = { id: "user-2", role: "MEMBER", companyId: "comp-1", isActive: true };
      (prisma.user.findFirst as jest.Mock).mockResolvedValue(targetUser);
      (prisma.user.update as jest.Mock).mockResolvedValue({ ...targetUser, role: "MANAGER" });

      const result = await companyService.updateMemberRole("comp-1", "user-2", {
        role: "MANAGER",
      });

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: "user-2" },
        data: { role: "MANAGER" },
        select: expect.any(Object),
      });
      expect(result.role).toBe("MANAGER");
    });

    it("should throw NotFoundError if user not in company or inactive", async () => {
      (prisma.user.findFirst as jest.Mock).mockResolvedValue(null);

      await expect(
        companyService.updateMemberRole("comp-1", "user-2", { role: "MANAGER" }),
      ).rejects.toThrow(NotFoundError);
    });

    it("should throw BadRequestError if trying to demote sole admin", async () => {
      const targetUser = { id: "user-2", role: "ADMIN", companyId: "comp-1", isActive: true };
      (prisma.user.findFirst as jest.Mock).mockResolvedValue(targetUser);
      (prisma.user.count as jest.Mock).mockResolvedValue(1); // Sole admin

      await expect(
        companyService.updateMemberRole("comp-1", "user-2", { role: "MEMBER" }),
      ).rejects.toThrow(BadRequestError);
    });
  });

  describe("removeMember", () => {
    it("should soft delete member successfully", async () => {
      const targetUser = { id: "user-2", role: "MEMBER", companyId: "comp-1", isActive: true };
      (prisma.user.findFirst as jest.Mock).mockResolvedValue(targetUser);
      (prisma.user.update as jest.Mock).mockResolvedValue({ ...targetUser, isActive: false });

      const result = await companyService.removeMember("comp-1", "user-2");

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: "user-2" },
        data: { isActive: false },
        select: expect.any(Object),
      });
      expect(result.isActive).toBe(false);
    });

    it("should throw BadRequestError if removing sole admin", async () => {
      const targetUser = { id: "user-2", role: "ADMIN", companyId: "comp-1", isActive: true };
      (prisma.user.findFirst as jest.Mock).mockResolvedValue(targetUser);
      (prisma.user.count as jest.Mock).mockResolvedValue(1); // Sole admin

      await expect(companyService.removeMember("comp-1", "user-2")).rejects.toThrow(
        BadRequestError,
      );
    });
  });
});
