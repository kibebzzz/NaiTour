import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const apiDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

describe("Node strip-only API runtime compatibility", () => {
  it("loads the API application module graph with the configured Node TypeScript mode", () => {
    const result = spawnSync(
      process.execPath,
      [
        "--experimental-strip-types",
        "--input-type=module",
        "--eval",
        "await import('./src/app.ts')",
      ],
      {
        cwd: apiDirectory,
        encoding: "utf8",
        env: {
          PATH: process.env.PATH ?? "",
          SystemRoot: process.env.SystemRoot ?? "",
          NODE_ENV: "test",
          API_HOST: "127.0.0.1",
          API_PORT: "3000",
          WEB_ORIGIN: "http://localhost:5173",
          DATABASE_URL:
            "postgresql://naitour_test:naitour_test@127.0.0.1:1/naitour_strip_runtime_test",
          JWT_SECRET: "runtime-only-test-secret-that-is-not-used-for-authentication",
          PRIVATE_STORAGE_ROOT: resolve(tmpdir(), "naitour-node-strip-runtime-test"),
        },
      },
    );

    expect(result.error, result.stderr).toBeUndefined();
    expect(result.status, result.stderr || result.stdout).toBe(0);
  }, 20_000);
});
