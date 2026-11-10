import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parse } from "dotenv";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const apiDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const developmentEnvPath = resolve(apiDirectory, ".env");
const testEnvPath = resolve(apiDirectory, ".env.test");

if (existsSync(testEnvPath)) {
  console.error("apps/api/.env.test already exists; it was left unchanged.");
  process.exit(1);
}

try {
  const developmentValues = parse(readFileSync(developmentEnvPath, "utf8"));
  if (!developmentValues.DATABASE_URL) throw new Error("missing database setting");

  const testUrl = new URL(developmentValues.DATABASE_URL);
  if (
    !["postgresql:", "postgres:"].includes(testUrl.protocol) ||
    testUrl.pathname !== "/naitour_dev" ||
    !["localhost", "127.0.0.1", "[::1]"].includes(testUrl.hostname)
  ) {
    throw new Error("development database is not the expected local database");
  }

  testUrl.pathname = "/naitour_test";
  writeFileSync(testEnvPath, `TEST_DATABASE_URL=${testUrl.toString()}\n`, {
    flag: "wx",
    mode: 0o600,
  });
  console.log("Created ignored apps/api/.env.test for local naitour_test; credentials withheld.");
} catch {
  console.error("Could not prepare the isolated test environment; connection details withheld.");
  process.exitCode = 1;
}
