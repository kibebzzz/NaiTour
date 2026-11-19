import { config } from "dotenv";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { PrismaClient as PrismaClientType, Prisma } from "../generated/prisma/client.ts";
import type {
  GeneralLocationImportRecord,
  GeneralLocationImportStore,
  GeneralLocationImportTarget,
} from "../tourism/general-location-import.ts";
import { generalAttractionLocationManifest } from "../data/general-attraction-location-manifest.ts";
import {
  applyGeneralLocationImport,
  generalLocationImportConfirmation,
  previewGeneralLocationImport,
} from "../tourism/general-location-import.ts";

const apiDirectory = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const args = process.argv.slice(2);
const targetArg = args.find((argument) => argument.startsWith("--target="));
const targetValue = targetArg?.slice("--target=".length);
const applyRequested = args.includes("--apply");
const unknownArguments = args.filter(
  (argument) => argument !== "--apply" && !argument.startsWith("--target="),
);

if (unknownArguments.length || !["naitour_dev", "naitour_test"].includes(targetValue ?? "")) {
  console.error("Provide --target=naitour_dev or --target=naitour_test. Writes require --apply.");
  process.exit(1);
}

const target = targetValue as GeneralLocationImportTarget;
const environmentFile = resolve(apiDirectory, target === "naitour_test" ? ".env.test" : ".env");
const environment = config({ path: environmentFile, override: true, quiet: true });
const configuredUrl =
  target === "naitour_test"
    ? environment.parsed?.TEST_DATABASE_URL
    : environment.parsed?.DATABASE_URL;

if (!configuredUrl) {
  console.error(`The local environment file does not define the ${target} database connection.`);
  process.exit(1);
}

try {
  const url = new URL(configuredUrl);
  if (
    !["postgresql:", "postgres:"].includes(url.protocol) ||
    url.pathname !== `/${target}` ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  ) {
    throw new Error("target mismatch");
  }
} catch {
  console.error(
    `The configured connection must target local ${target}; connection details withheld.`,
  );
  process.exit(1);
}

process.env.DATABASE_URL = configuredUrl;
const { env } = await import("../config/env.ts");
const { PrismaClient: PrismaClientConstructor, Prisma: PrismaNamespace } =
  await import("../generated/prisma/client.ts");
const { PrismaPg } = await import("@prisma/adapter-pg");
const client = new PrismaClientConstructor({
  adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
});

function createStore(
  database: PrismaClientType | Prisma.TransactionClient,
  allowTransaction = false,
): GeneralLocationImportStore {
  return {
    async currentDatabase() {
      const rows = await database.$queryRaw<Array<{ database_name: string }>>`
        SELECT current_database() AS database_name
      `;
      return rows[0]?.database_name ?? "";
    },
    async findAttractions(slugs) {
      const rows = await database.attraction.findMany({
        where: { slug: { in: slugs } },
        select: {
          id: true,
          slug: true,
          status: true,
          category: { select: { isActive: true } },
          generalLocation: { select: { id: true } },
          entrances: {
            where: { verificationStatus: "VERIFIED", archivedAt: null },
            take: 1,
            select: { id: true },
          },
        },
      });
      return rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        status: row.status,
        categoryIsActive: row.category.isActive,
        hasGeneralLocation: row.generalLocation !== null,
        hasVerifiedEntrance: row.entrances.length > 0,
      }));
    },
    async createLocation(attractionId: string, record: GeneralLocationImportRecord) {
      return database.attractionGeneralLocation.create({
        data: {
          attractionId,
          locationType: "GENERAL_ATTRACTION_POINT",
          latitude: record.latitude,
          longitude: record.longitude,
          accuracyMeters: record.accuracyMeters,
          sourceUrl: record.sourceUrl,
          publisher: record.publisher,
          sourceCheckedAt: new Date(`${record.sourceCheckedAt}T00:00:00.000Z`),
          supportedFacts: record.supportedFacts,
        },
        select: { id: true },
      });
    },
    async transaction<T>(operation: (transactionStore: GeneralLocationImportStore) => Promise<T>) {
      if (!allowTransaction || !("$transaction" in database)) {
        throw new Error("Nested import transactions are not supported.");
      }
      return database.$transaction((transaction) => operation(createStore(transaction, false)), {
        isolationLevel: PrismaNamespace.TransactionIsolationLevel.Serializable,
      });
    },
  };
}

const store = createStore(client, true);
try {
  const plan = await previewGeneralLocationImport(generalAttractionLocationManifest, target, store);
  console.log(`General attraction location import preview for ${target}:`);
  if (plan.items.length) {
    console.table(
      plan.items.map(({ record, status }) => ({
        attraction: record.attractionSlug,
        locationType: "GENERAL_ATTRACTION_POINT",
        latitude: record.latitude,
        longitude: record.longitude,
        publisher: record.publisher,
        sourceUrl: record.sourceUrl,
        status,
      })),
    );
  } else {
    console.log("The manifest is empty; no attraction locations are proposed.");
  }
  const createCount = plan.items.filter(({ status }) => status === "READY_TO_CREATE").length;
  const duplicateCount = plan.items.filter(({ status }) => status === "SKIP_ALREADY_EXISTS").length;
  const blockedCount = plan.items.filter(({ status }) => status.startsWith("BLOCKED_")).length;
  console.log(
    `Create: ${createCount}; skip existing: ${duplicateCount}; blocked: ${blockedCount}.`,
  );

  if (!applyRequested) {
    console.log("Read-only preview complete. No records were written.");
  } else {
    if (!plan.canApply) throw new Error("The preview contains blocked records.");
    const prompt = createInterface({ input: stdin, output: stdout });
    let confirmation: string;
    try {
      confirmation = await prompt.question(
        `Type exactly: ${generalLocationImportConfirmation(target)}\n> `,
      );
    } finally {
      prompt.close();
    }
    const result = await applyGeneralLocationImport(
      generalAttractionLocationManifest,
      target,
      confirmation,
      store,
    );
    console.log(
      `Created ${result.created.length}; skipped ${result.skipped.length} existing records.`,
    );
    for (const item of result.created) console.log(`Created ${item.attractionSlug} (${item.id}).`);
    for (const slug of result.skipped) console.log(`Skipped ${slug}; a location already exists.`);
  }
} catch (error) {
  const message =
    error instanceof Error &&
    /^(Database target mismatch|Import confirmation|General-location import manifest|Import contains|Import preflight)/.test(
      error.message,
    )
      ? error.message
      : "General-location import failed; database diagnostics were withheld.";
  console.error(message);
  process.exitCode = 1;
} finally {
  await client.$disconnect();
}
