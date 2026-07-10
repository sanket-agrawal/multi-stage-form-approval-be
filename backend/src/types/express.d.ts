import type { UserRole } from "@prisma/client";

declare global {
  namespace Express {
    interface Request {
      user?: {
        userId: string;
        companyId: string;
        role: UserRole;
      };
      /** Raw body buffer — preserved for webhook signature verification. */
      rawBody?: Buffer;
    }
  }
}

export {};
