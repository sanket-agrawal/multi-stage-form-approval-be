import type { Request, Response } from "express";
import * as authController from "../auth.controller";
import * as authService from "../auth.service";

jest.mock("../auth.service");

describe("auth.controller", () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;

  beforeEach(() => {
    mockReq = {};
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    jest.clearAllMocks();
  });

  describe("register", () => {
    it("should call authService.register and send 201 success response", async () => {
      const input = {
        companyName: "Acme Corp",
        companySlug: "acme",
        adminName: "Alice Smith",
        adminEmail: "alice@acme.com",
        password: "password123",
      };
      mockReq.body = input;

      const mockServiceResult = {
        user: { id: "user-1", email: "alice@acme.com" },
        tokens: { accessToken: "access-token", refreshToken: "refresh-token" },
      };
      (authService.register as jest.Mock).mockResolvedValue(mockServiceResult);

      await authController.register(mockReq as Request, mockRes as Response);

      expect(authService.register).toHaveBeenCalledWith(input);
      expect(mockRes.status).toHaveBeenCalledWith(201);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          statusCode: 201,
          message: "Company registered successfully",
          data: expect.objectContaining({
            user: mockServiceResult.user,
            accessToken: "access-token",
            refreshToken: "refresh-token",
          }),
        }),
      );
    });
  });

  describe("login", () => {
    it("should call authService.login and send 200 success response", async () => {
      const input = { email: "alice@acme.com", password: "password123" };
      mockReq.body = input;

      const mockServiceResult = {
        user: { id: "user-1", email: "alice@acme.com" },
        tokens: { accessToken: "access-token", refreshToken: "refresh-token" },
      };
      (authService.login as jest.Mock).mockResolvedValue(mockServiceResult);

      await authController.login(mockReq as Request, mockRes as Response);

      expect(authService.login).toHaveBeenCalledWith(input);
      expect(mockRes.status).toHaveBeenCalledWith(200);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          statusCode: 200,
          message: "Login successful",
          data: expect.objectContaining({
            user: mockServiceResult.user,
            accessToken: "access-token",
            refreshToken: "refresh-token",
          }),
        }),
      );
    });
  });

  describe("refresh", () => {
    it("should call authService.refreshTokens and return rotated tokens", async () => {
      mockReq.body = { refreshToken: "old-refresh-token" };

      const mockTokens = { accessToken: "new-access-token", refreshToken: "new-refresh-token" };
      (authService.refreshTokens as jest.Mock).mockResolvedValue(mockTokens);

      await authController.refresh(mockReq as Request, mockRes as Response);

      expect(authService.refreshTokens).toHaveBeenCalledWith("old-refresh-token");
      expect(mockRes.status).toHaveBeenCalledWith(200);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          statusCode: 200,
          message: "Tokens refreshed successfully",
          data: mockTokens,
        }),
      );
    });
  });

  describe("logout", () => {
    it("should call authService.logout and return success response", async () => {
      mockReq.body = { refreshToken: "some-refresh-token" };

      (authService.logout as jest.Mock).mockResolvedValue(undefined);

      await authController.logout(mockReq as Request, mockRes as Response);

      expect(authService.logout).toHaveBeenCalledWith("some-refresh-token");
      expect(mockRes.status).toHaveBeenCalledWith(200);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          statusCode: 200,
          message: "Logged out successfully",
          data: null,
        }),
      );
    });
  });

  describe("me", () => {
    it("should call authService.getMe with req.user data and return profile", async () => {
      mockReq.user = { userId: "user-123", companyId: "comp-456", role: "ADMIN" };

      const mockUser = { id: "user-123", email: "alice@acme.com", role: "ADMIN" };
      (authService.getMe as jest.Mock).mockResolvedValue(mockUser);

      await authController.me(mockReq as Request, mockRes as Response);

      expect(authService.getMe).toHaveBeenCalledWith("user-123", "comp-456");
      expect(mockRes.status).toHaveBeenCalledWith(200);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          statusCode: 200,
          message: "User profile retrieved",
          data: { user: mockUser },
        }),
      );
    });
  });
});
