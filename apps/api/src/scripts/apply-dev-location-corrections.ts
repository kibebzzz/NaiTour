import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { Prisma } from "../generated/prisma/client.ts";
import { env } from "../config/env.ts";
import { prisma } from "../db/prisma.ts";
import {
  applyLocationCorrectionPlan,
  assertLocalDevelopmentDatabaseUrl,
  developmentLocationCorrectionPlan,
  developmentConfirmationPhrase,
  isDevelopmentConfirmationAccepted,
  previewLocationCorrectionPlan,
  SafeLocationCorrectionError,
} from "../tourism/location-correction-workflow.ts";

type Mode = "--preview" | "--apply";

function parseMode(args: string[]): Mode {
  if (args.length !== 1 || !["--preview", "--apply"].includes(args[0]!)) {
    throw new SafeLocationCorrectionError("Choose exactly one mode: --preview or --apply.");
  }
  return args[0] as Mode;
}

async function withReadOnlyPreview() {
  return prisma.$transaction(
    async (transaction) => {
      await transaction.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      return previewLocationCorrectionPlan(transaction, developmentLocationCorrectionPlan);
    },
    { timeout: 30_000 },
  );
}

async function confirmDevelopmentWrite(): Promise<boolean> {
  const terminal = createInterface({ input: stdin, output: stdout });
  try {
    const answer = await terminal.question(`Type "${developmentConfirmationPhrase}" to continue: `);
    return isDevelopmentConfirmationAccepted(answer);
  } finally {
    terminal.close();
  }
}

async function main() {
  const mode = parseMode(process.argv.slice(2));
  assertLocalDevelopmentDatabaseUrl(env.DATABASE_URL);
  const preview = await withReadOnlyPreview();
  console.log(JSON.stringify(preview, null, 2));

  if (mode === "--preview") return;
  if (preview.updateCounts.attractions === 0 && preview.updateCounts.activities === 0) {
    console.log("All reviewed location values are already applied; no writes were needed.");
    return;
  }
  if (!(await confirmDevelopmentWrite())) {
    console.log("Confirmation did not match; no location changes were made.");
    return;
  }

  const result = await prisma.$transaction(
    (transaction) => applyLocationCorrectionPlan(transaction, developmentLocationCorrectionPlan),
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 10_000,
      timeout: 30_000,
    },
  );
  console.log(JSON.stringify(result, null, 2));
}

try {
  await main();
} catch (error) {
  const message =
    error instanceof SafeLocationCorrectionError
      ? error.message
      : "Development location correction failed; database details were withheld.";
  console.error(message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
