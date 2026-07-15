import type { Request, Response } from "express";
import * as companyController from "../company.controller";
import * as companyService from "../company.service";
import { prisma } from "@/infra/prisma";

jest.mock("../company.service");
jest.mock("@/infra/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
    },
  },
}));

describe("company.controller", () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;

  beforeEach(() => {
    mockReq = {
      user: { userId: "user-1", companyId: "comp-1", role: "ADMIN" },
      body: {},
      params: {},
      query: {},
    };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    jest.clearAllMocks();
  });

  describe("getCompany", () => {
    it("should retrieve company via companyService and send 200 response", async () => {
      const mockCompany = { id: "comp-1", name: "Acme" };
      (companyService.getCompany as jest.Mock).mockResolvedValue(mockCompany);

      await companyController.getCompany(mockReq as Request, mockRes as Response);

      expect(companyService.getCompany).toHaveBeenCalledWith("comp-1");
      expect(mockRes.status).toHaveBeenCalledWith(200);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          message: "Company retrieved successfully",
          data: mockCompany,
        }),
      );
    });
  });

  describe("updateCompany", () => {
    it("should update company via companyService and send 200 response", async () => {
      const updateData = { name: "New Acme" };
      mockReq.body = updateData;

      const mockCompany = { id: "comp-1", name: "New Acme" };
      (companyService.updateCompany as jest.Mock).mockResolvedValue(mockCompany);

      await companyController.updateCompany(mockReq as Request, mockRes as Response);

      expect(companyService.updateCompany).toHaveBeenCalledWith("comp-1", updateData);
      expect(mockRes.status).toHaveBeenCalledWith(200);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          message: "Company updated successfully",
          data: mockCompany,
        }),
      );
    });
  });

  describe("inviteMember", () => {
    it("should invite member via companyService and send 201 response", async () => {
      const inviteData = {
        email: "new@acme.com",
        role: "MEMBER",
        firstName: "New",
        lastName: "User",
      };
      mockReq.body = inviteData;

      (prisma.user.findUnique as jest.Mock).mockResolvedValue({ email: "admin@acme.com" });
      const mockInviteResult = { id: "invite-1", email: "new@acme.com" };
      (companyService.inviteMember as jest.Mock).mockResolvedValue(mockInviteResult);

      await companyController.inviteMember(mockReq as Request, mockRes as Response);

      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: "user-1" },
        select: { email: true },
      });
      expect(companyService.inviteMember).toHaveBeenCalledWith(
        "comp-1",
        "admin@acme.com",
        inviteData,
      );
      expect(mockRes.status).toHaveBeenCalledWith(201);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          statusCode: 201,
          message: "Invitation sent successfully",
          data: mockInviteResult,
        }),
      );
    });
  });

  describe("acceptInvite", () => {
    it("should accept invite via companyService and send 201 response", async () => {
      const acceptData = { token: "token123", password: "pwd", firstName: "Jane", lastName: "Doe" };
      mockReq.body = acceptData;

      const mockAcceptResult = { user: { id: "user-new", email: "jane@acme.com" } };
      (companyService.acceptInvite as jest.Mock).mockResolvedValue(mockAcceptResult);

      await companyController.acceptInvite(mockReq as Request, mockRes as Response);

      expect(companyService.acceptInvite).toHaveBeenCalledWith(acceptData);
      expect(mockRes.status).toHaveBeenCalledWith(201);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          statusCode: 201,
          message: "Invitation accepted successfully",
          data: mockAcceptResult,
        }),
      );
    });
  });

  describe("getMembers", () => {
    it("should retrieve members list and send paginated response", async () => {
      mockReq.query = { page: 1, limit: 10 } as any;

      const mockMembers = [{ id: "user-1", email: "alice@acme.com" }];
      (companyService.getMembers as jest.Mock).mockResolvedValue({
        members: mockMembers,
        total: 1,
      });

      await companyController.getMembers(mockReq as Request, mockRes as Response);

      expect(companyService.getMembers).toHaveBeenCalledWith("comp-1", 1, 10);
      expect(mockRes.status).toHaveBeenCalledWith(200);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          statusCode: 200,
          message: "Members retrieved successfully",
          data: mockMembers,
          meta: expect.objectContaining({
            page: 1,
            limit: 10,
            total: 1,
            totalPages: 1,
          }),
        }),
      );
    });
  });

  describe("updateMemberRole", () => {
    it("should update member role and return success response", async () => {
      mockReq.params = { userId: "user-2" };
      mockReq.body = { role: "MANAGER" };

      const mockMember = { id: "user-2", role: "MANAGER" };
      (companyService.updateMemberRole as jest.Mock).mockResolvedValue(mockMember);

      await companyController.updateMemberRole(mockReq as Request, mockRes as Response);

      expect(companyService.updateMemberRole).toHaveBeenCalledWith("comp-1", "user-2", {
        role: "MANAGER",
      });
      expect(mockRes.status).toHaveBeenCalledWith(200);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          message: "Member role updated successfully",
          data: mockMember,
        }),
      );
    });
  });

  describe("removeMember", () => {
    it("should remove member and return success response", async () => {
      mockReq.params = { userId: "user-2" };

      const mockMember = { id: "user-2", isActive: false };
      (companyService.removeMember as jest.Mock).mockResolvedValue(mockMember);

      await companyController.removeMember(mockReq as Request, mockRes as Response);

      expect(companyService.removeMember).toHaveBeenCalledWith("comp-1", "user-2");
      expect(mockRes.status).toHaveBeenCalledWith(200);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          message: "Member removed successfully",
          data: mockMember,
        }),
      );
    });
  });
});
