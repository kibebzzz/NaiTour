import { prisma } from "../db/prisma.ts";

try {
  await prisma.$connect();
  await prisma.$queryRaw`SELECT 1`;
  console.log("PostgreSQL connection verified.");
} catch {
  console.error("PostgreSQL connection check failed; connection details were omitted.");
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
