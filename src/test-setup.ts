jest.mock("@/config", () => ({
  env: {
    NODE_ENV: "test",
    PORT: 4000,
    HOST: "0.0.0.0",
    DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/db",
    REDIS_HOST: "localhost",
    REDIS_PORT: 6379,
    JWT_SECRET: "my_very_long_test_jwt_secret_that_is_at_least_32_characters_long",
    JWT_REFRESH_SECRET: "my_very_long_test_jwt_refresh_secret_that_is_at_least_32_characters_long",
    JWT_EXPIRES_IN: "15m",
    JWT_REFRESH_EXPIRES_IN: "7d",
    CORS_ORIGINS: ["http://localhost:3000"],
    LOG_LEVEL: "info",
    RATE_LIMIT_WINDOW_MS: 15 * 60 * 1000,
    RATE_LIMIT_MAX: 100,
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
  morganStream: {
    write: jest.fn(),
  },
}));
