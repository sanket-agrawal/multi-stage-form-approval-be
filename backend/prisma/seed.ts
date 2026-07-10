import { prisma } from "../src/infra/prisma";

async function seed() {
  // eslint-disable-next-line no-console
  console.log("🌱 Seeding database...");

  // Add your seed data here
  // Example:
  // await prisma.company.create({
  //   data: {
  //     name: "Acme Corp",
  //     slug: "acme-corp",
  //   },
  // });

  // eslint-disable-next-line no-console
  console.log("✅ Seeding complete");
}

seed()
  .catch((e) => {
    // eslint-disable-next-line no-console
    console.error("Seed failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
