import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "dotenv";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.ts";
import { importTourismContent, TourismImportConflictError } from "./tourism-import-core.ts";

type Target = "test" | "dev";

function printUsage(): never {
  console.error(
    "Usage: npm run content:import -- --target test|dev [--dry-run|--apply] [--confirm-naitour-dev]",
  );
  process.exit(2);
}

function parseOptions(args: string[]) {
  let target: Target | undefined;
  let apply = false;
  let dryRun = false;
  let confirmDev = false;
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--target") {
      const value = args[++index];
      if (value !== "test" && value !== "dev") printUsage();
      target = value;
    } else if (argument === "--apply") {
      apply = true;
    } else if (argument === "--dry-run") {
      dryRun = true;
    } else if (argument === "--confirm-naitour-dev") {
      confirmDev = true;
    } else {
      printUsage();
    }
  }
  if (!target || (apply && dryRun)) printUsage();
  return { target, apply, confirmDev };
}

function getTargetConnectionString(target: Target, apiDirectory: string, confirmDev: boolean) {
  const envPath = resolve(apiDirectory, target === "test" ? ".env.test" : ".env");
  const values = parse(readFileSync(envPath, "utf8"));
  const connectionString = target === "test" ? values.TEST_DATABASE_URL : values.DATABASE_URL;
  if (!connectionString) throw new Error("Required target database setting is missing.");
  if (target === "test" && Object.keys(values).some((key) => key !== "TEST_DATABASE_URL")) {
    throw new Error("The test environment must contain only TEST_DATABASE_URL.");
  }

  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error("The target database setting is not a valid PostgreSQL URL.");
  }
  const expectedDatabase = target === "test" ? "naitour_test" : "naitour_dev";
  if (
    !["postgresql:", "postgres:"].includes(url.protocol) ||
    url.pathname !== `/${expectedDatabase}` ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  ) {
    throw new Error(`The selected target must be the local ${expectedDatabase} database.`);
  }
  if (target === "dev" && !confirmDev) {
    throw new Error(
      "A separate --confirm-naitour-dev flag is required for the development target.",
    );
  }
  return { connectionString, expectedDatabase };
}

function reportSummary(summary: Awaited<ReturnType<typeof importTourismContent>>) {
  console.log(`Mode: ${summary.dryRun ? "dry-run (read-only)" : "apply"}`);
  console.log(
    `Categories: ${summary.categories.created} to create; ${summary.categories.existing} already present.`,
  );
  console.log(
    `Attractions: ${summary.attractions.created} to create; ${summary.attractions.existing} already present.`,
  );
  console.log(
    `Activities: ${summary.activities.created} to create; ${summary.activities.existing} already present.`,
  );
  console.log(
    `Source records: ${summary.dryRun ? summary.sources.planned : summary.sources.created} ${summary.dryRun ? "planned" : "created"}.`,
  );
  if (summary.conflicts.length) {
    console.log(`Slug conflicts requiring review: ${summary.conflicts.length}.`);
    for (const conflict of summary.conflicts) {
      console.log(`${conflict.type} ${conflict.slug}: ${conflict.reason}`);
    }
  }
}

const options = parseOptions(process.argv.slice(2));
const apiDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

try {
  const { connectionString, expectedDatabase } = getTargetConnectionString(
    options.target,
    apiDirectory,
    options.confirmDev,
  );
  const database = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    await database.$connect();
    const [actual] = await database.$queryRaw<{ database_name: string }[]>`
      SELECT current_database() AS database_name
    `;
    if (actual?.database_name !== expectedDatabase) {
      throw new Error("The connected database does not match the selected target.");
    }
    const summary = await importTourismContent(database, { apply: options.apply });
    console.log(`Verified database target: ${expectedDatabase}.`);
    reportSummary(summary);
  } finally {
    await database.$disconnect();
  }
} catch (error) {
  if (error instanceof TourismImportConflictError) {
    console.error(error.message);
  } else if (error instanceof Error && error.message.startsWith("The ")) {
    console.error(error.message);
  } else {
    console.error("Tourism content import failed; database details were withheld.");
  }
  process.exitCode = 1;
}
