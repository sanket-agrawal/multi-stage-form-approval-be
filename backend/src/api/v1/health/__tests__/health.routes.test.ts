const mockGet = jest.fn();
jest.mock("express", () => {
  const actualExpress = jest.requireActual("express");
  return {
    ...actualExpress,
    Router: () => ({
      get: mockGet,
    }),
  };
});

describe("Health check routes", () => {
  beforeEach(() => {
    mockGet.mockClear();
  });

  it("should register /health route with correct handler", () => {
    // Import to trigger route registration
    require("../health.routes");

    expect(mockGet).toHaveBeenCalledWith("/health", expect.any(Function));

    const handler = mockGet.mock.calls[0][1];
    const mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };

    handler({}, mockRes);

    expect(mockRes.status).toHaveBeenCalledWith(200);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        statusCode: 200,
        message: "Service is healthy",
        data: expect.objectContaining({
          status: "ok",
          timestamp: expect.any(String),
          uptime: expect.any(Number),
        }),
      })
    );
  });
});
