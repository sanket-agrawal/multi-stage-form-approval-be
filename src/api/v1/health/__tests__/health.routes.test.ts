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

// Mock dependencies
const mockQueryRaw = jest.fn().mockResolvedValue([1]);
jest.mock("@/infra/prisma", () => ({
  prisma: {
    $queryRaw: (...args: any[]) => mockQueryRaw(...args),
  },
}));

const mockPing = jest.fn().mockResolvedValue("PONG");
jest.mock("@/infra/redis", () => ({
  getRedisClient: () => ({
    ping: mockPing,
  }),
}));

const mockGetJobCounts = jest.fn().mockResolvedValue({ waiting: 0, active: 0 });
jest.mock("@/infra/bullmq", () => ({
  getQueue: () => ({
    getJobCounts: mockGetJobCounts,
  }),
}));

describe("Health check routes", () => {
  beforeEach(() => {
    mockGet.mockClear();
    mockQueryRaw.mockClear();
    mockPing.mockClear();
    mockGetJobCounts.mockClear();
  });

  it("should register /health route with correct handler and return healthy status", async () => {
    // Import to trigger route registration
    require("../health.routes");

    expect(mockGet).toHaveBeenCalledWith("/health", expect.any(Function));

    const handler = mockGet.mock.calls[0][1];
    const mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };

    // Await the async handler
    await handler({}, mockRes);

    expect(mockQueryRaw).toHaveBeenCalled();
    expect(mockPing).toHaveBeenCalled();
    expect(mockGetJobCounts).toHaveBeenCalled();

    expect(mockRes.status).toHaveBeenCalledWith(200);
    expect(mockRes.json).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "ok",
        services: expect.objectContaining({
          db: expect.objectContaining({ status: "ok" }),
          redis: expect.objectContaining({ status: "ok" }),
          queue: expect.objectContaining({ status: "ok" }),
        }),
        uptime: expect.any(Number),
        version: expect.any(String),
      }),
    );
  });
});
