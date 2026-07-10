import type { Response } from "express";
import { successResponse, errorResponse, paginatedResponse } from "../apiResponse";

describe("apiResponse utilities", () => {
  let mockRes: Partial<Response>;

  beforeEach(() => {
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
  });

  describe("successResponse", () => {
    it("should send a success response with default message and status 200", () => {
      const data = { id: 1, name: "Test" };
      successResponse(mockRes as Response, data);

      expect(mockRes.status).toHaveBeenCalledWith(200);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: true,
        statusCode: 200,
        message: "Success",
        data,
      });
    });

    it("should send a success response with custom message and status code", () => {
      const data = { id: 1 };
      successResponse(mockRes as Response, data, "Created successfully", 201);

      expect(mockRes.status).toHaveBeenCalledWith(201);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: true,
        statusCode: 201,
        message: "Created successfully",
        data,
      });
    });
  });

  describe("errorResponse", () => {
    it("should send an error response with defaults", () => {
      errorResponse(mockRes as Response);

      expect(mockRes.status).toHaveBeenCalledWith(500);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: false,
        statusCode: 500,
        message: "Internal Server Error",
        data: null,
      });
    });

    it("should send an error response with custom message, status, and data details", () => {
      const details = [{ field: "email", message: "Invalid" }];
      errorResponse(mockRes as Response, "Validation Error", 400, details);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: false,
        statusCode: 400,
        message: "Validation Error",
        data: details,
      });
    });
  });

  describe("paginatedResponse", () => {
    it("should send a success response with pagination metadata", () => {
      const data = [{ id: 1 }, { id: 2 }];
      const meta = { page: 1, limit: 10, total: 25 };

      paginatedResponse(mockRes as Response, data, meta);

      expect(mockRes.status).toHaveBeenCalledWith(200);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: true,
        statusCode: 200,
        message: "Success",
        data,
        meta: {
          page: 1,
          limit: 10,
          total: 25,
          totalPages: 3,
        },
      });
    });

    it("should calculate correct totalPages when total is exactly divisible by limit", () => {
      const data = [{ id: 1 }];
      const meta = { page: 1, limit: 10, total: 20 };

      paginatedResponse(mockRes as Response, data, meta, "Fetched list", 200);

      expect(mockRes.status).toHaveBeenCalledWith(200);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: true,
        statusCode: 200,
        message: "Fetched list",
        data,
        meta: {
          page: 1,
          limit: 10,
          total: 20,
          totalPages: 2,
        },
      });
    });
  });
});
