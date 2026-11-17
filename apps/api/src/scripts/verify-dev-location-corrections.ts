import { Prisma } from "../generated/prisma/client.ts";
import { env } from "../config/env.ts";
import { prisma } from "../db/prisma.ts";
import {
  assertLocalDevelopmentDatabaseUrl,
  developmentLocationCorrectionPlan,
  verifyLocationCorrectionPlan,
} from "../tourism/location-correction-workflow.ts";

try {
  assertLocalDevelopmentDatabaseUrl(env.DATABASE_URL);
  const result = await prisma.$transaction(
    async (transaction) => {
      await transaction.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      return verifyLocationCorrectionPlan(transaction, developmentLocationCorrectionPlan);
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30_000 },
  );
  console.log(JSON.stringify(result, null, 2));
} catch {
  console.error(
    "Read-only development location verification failed; database details were withheld.",
  );
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
