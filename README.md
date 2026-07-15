# Multi-Stage Form Approval SaaS Backend

A production-grade, multi-tenant, multi-stage form approval SaaS backend built with Node.js, Express, TypeScript, Prisma, and PostgreSQL.

## Features

- **Multi-Tenant Architecture**: Complete logical isolation of data by company.
- **Dynamic Form Builder**: Custom forms configuration with server-side Zod validation.
- **Multi-Stage Approval Workflows**: Custom multi-stage approval routing with concurrency safety (PostgreSQL row locks).
- **Audit Trails**: Complete chronological audit logs of all submission stage transitions.
- **PDF Export**: PDF generation using PDFKit, with AWS S3/R2 caching.
- **Billing & Subscriptions**: Stripe/Razorpay subscription lifecycle integration with idempotency handling.
- **Background Jobs**: BullMQ and Redis for robust worker queues (notifications, reminders, emails).

---

## Directory Structure

```
├── .github/          # CI Pipeline (GitHub Actions)
├── k6/               # Load tests
├── logrotate/        # Production logging rotation configuration
├── nginx/            # Reverse proxy rate-limiting configuration
├── prisma/           # Database schema & migrations
├── scripts/          # VPS deploy scripts
├── src/              # Express TypeScript Application
│   ├── api/          # Route handlers & controllers
│   ├── config/       # Environment config
│   ├── infra/        # Database, Redis, BullMQ, and payment clients
│   └── shared/       # Middlewares & utilities
├── docker-compose.yml
├── Dockerfile
├── package.json
└── tsconfig.json
```

---

## Getting Started

### Prerequisites

- Node.js >= 20.x
- PostgreSQL 16
- Redis 7

### Installation

1. Install dependencies:
   ```bash
   npm install
   ```

2. Copy the environment template and customize it:
   ```bash
   cp .env.example .env
   ```

3. Run migrations and database seeding:
   ```bash
   npx prisma migrate dev
   npm run db:seed
   ```

4. Start development server:
   ```bash
   npm run dev
   ```

---

## Testing

### Unit Tests
```bash
npm test
```

### Integration Tests
Requires a test database connection.
```bash
$env:DATABASE_URL_TEST="postgresql://postgres:admin@localhost:5432/form_approval_test?schema=public"
npm run test:integration
```
