import { Client } from "pg";
import { config } from "dotenv";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const apiDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envResult = config({ path: resolve(apiDirectory, ".env.test"), quiet: true });
const testDatabaseUrl = envResult.parsed?.TEST_DATABASE_URL;

function safeFailure(message) {
  console.error(message);
  process.exitCode = 1;
}

let parsedUrl;
try {
  if (!testDatabaseUrl) throw new Error("missing test URL");
  parsedUrl = new URL(testDatabaseUrl);
  if (
    !["postgresql:", "postgres:"].includes(parsedUrl.protocol) ||
    parsedUrl.pathname !== "/naitour_test" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(parsedUrl.hostname)
  ) {
    throw new Error("test URL is not the local naitour_test database");
  }
} catch {
  safeFailure("TEST_DATABASE_URL must target the local naitour_test database; details withheld.");
  process.exit(1);
}

const mode = process.argv[2];

if (mode === "create") {
  parsedUrl.pathname = "/postgres";
  const client = new Client({ connectionString: parsedUrl.toString() });

  try {
    await client.connect();
    const result = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [
      "naitour_test",
    ]);
    if (result.rowCount) {
      console.log("naitour_test already exists; no database changes made.");
    } else {
      await client.query('CREATE DATABASE "naitour_test"');
      console.log("Created naitour_test using the configured local database role.");
    }
  } catch (error) {
    const code =
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      typeof error.code === "string"
        ? error.code
        : "unknown";
    const reason =
      code === "42501"
        ? "PostgreSQL denied database creation (SQLSTATE 42501)."
        : `PostgreSQL test database setup failed (code ${code}); details withheld.`;
    safeFailure(reason);
  } finally {
    await client.end().catch(() => undefined);
  }

  process.exit(process.exitCode ?? 0);
}

const childEnvironment = {
  ...process.env,
  DATABASE_URL: testDatabaseUrl,
  TEST_DATABASE_URL: testDatabaseUrl,
  NODE_ENV: "test",
};

let executable;
let argumentsForCommand;

if (mode === "migrate") {
  executable = resolve(apiDirectory, "../../node_modules/prisma/build/index.js");
  argumentsForCommand = [executable, "migrate", "deploy"];
} else if (mode === "status") {
  executable = resolve(apiDirectory, "../../node_modules/prisma/build/index.js");
  argumentsForCommand = [executable, "migrate", "status"];
} else if (mode === "integration") {
  executable = resolve(apiDirectory, "../../node_modules/vitest/vitest.mjs");
  argumentsForCommand = [
    executable,
    "run",
    "--no-file-parallelism",
    "tests/integration/auth.integration.test.ts",
    "tests/integration/auth-sessions.integration.test.ts",
    "tests/integration/guide-application.integration.test.ts",
    "tests/integration/guide-private-media.integration.test.ts",
    "tests/integration/guide-media-upload.integration.test.ts",
    "tests/integration/guide-admin-review.integration.test.ts",
    "tests/integration/guide-services.integration.test.ts",
    "tests/integration/admin-guide-services.integration.test.ts",
    "tests/integration/public-guide-services.integration.test.ts",
    "tests/integration/tourist-guide-requests.integration.test.ts",
    "tests/integration/tourist-guide-bookings.integration.test.ts",
    "tests/integration/tourist-payments.integration.test.ts",
    "tests/integration/public-guides.integration.test.ts",
    "tests/integration/tourism.integration.test.ts",
    "tests/integration/tourism-import.integration.test.ts",
    "tests/integration/location-correction-workflow.integration.test.ts",
    "tests/integration/tourism-location.integration.test.ts",
    "tests/integration/tourism-entrances.integration.test.ts",
    "tests/integration/tourism-general-locations.integration.test.ts",
    "tests/integration/admin-operations.integration.test.ts",
  ];
} else if (mode === "integration-admin-audit") {
  executable = resolve(apiDirectory, "../../node_modules/vitest/vitest.mjs");
  argumentsForCommand = [
    executable,
    "run",
    "--no-file-parallelism",
    "tests/integration/guide-media-upload.integration.test.ts",
    "tests/integration/guide-admin-review.integration.test.ts",
    "tests/integration/admin-operations.integration.test.ts",
  ];
} else if (mode === "integration-bookings") {
  executable = resolve(apiDirectory, "../../node_modules/vitest/vitest.mjs");
  argumentsForCommand = [
    executable,
    "run",
    "--no-file-parallelism",
    "tests/integration/tourist-guide-bookings.integration.test.ts",
  ];
} else if (mode === "integration-payments") {
  executable = resolve(apiDirectory, "../../node_modules/vitest/vitest.mjs");
  argumentsForCommand = [
    executable,
    "run",
    "--no-file-parallelism",
    "tests/integration/tourist-payments.integration.test.ts",
  ];
} else if (mode === "locations") {
  executable = process.execPath;
  argumentsForCommand = [
    "--experimental-strip-types",
    "src/scripts/apply-test-location-corrections.ts",
  ];
} else {
  safeFailure(
    "Use mode create, migrate, status, integration, integration-admin-audit, integration-bookings, integration-payments, or locations.",
  );
  process.exit(1);
}

const child = spawnSync(process.execPath, argumentsForCommand, {
  cwd: apiDirectory,
  env: childEnvironment,
  stdio: "inherit",
});

if (child.error) {
  safeFailure("The isolated test database command could not start; details withheld.");
} else {
  process.exitCode = child.status ?? 1;
}
