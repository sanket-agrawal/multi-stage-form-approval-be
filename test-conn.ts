import { PrismaClient } from "@prisma/client";

const url = process.argv[2];
if (!url) {
  console.log("No URL provided");
  process.exit(1);
}

const prisma = new PrismaClient({
  datasources: {
    db: { url },
  },
});

prisma.$queryRaw`SELECT 1`
  .then(() => {
    console.log("CONN_SUCCESS");
  })
  .catch((err) => {
    console.log("CONN_FAILED: " + err.message);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
