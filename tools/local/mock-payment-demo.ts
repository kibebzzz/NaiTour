import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { config } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

type DemoOutcome = "SUCCEEDED" | "FAILED" | "TIMED_OUT";
type DemoCommand =
  | { type: "help" | "list" | "exit" }
  | { type: "inspect"; paymentId: string }
  | { type: "outcome"; paymentId: string; status: DemoOutcome };

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const loopbackHost = "127.0.0.1";
const loopbackDatabaseHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
const reservedSyntheticEmailSuffix = "@example.test";

class DemoConfigurationError extends Error {}

function parseCommand(line: string): DemoCommand | null {
  const parts = line.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!parts.length) return null;
  if (parts.length === 1 && ["help", "?"].includes(parts[0]!)) return { type: "help" };
  if (parts.length === 1 && parts[0] === "list") return { type: "list" };
  if (parts.length === 1 && ["exit", "quit"].includes(parts[0]!)) return { type: "exit" };
  if (parts.length === 2 && ["pending", "inspect"].includes(parts[0]!)) {
    if (!uuidPattern.test(parts[1]!)) return null;
    return { type: "inspect", paymentId: parts[1]! };
  }
  if (parts.length === 2 && ["success", "failure", "timeout"].includes(parts[0]!)) {
    if (!uuidPattern.test(parts[1]!)) return null;
    const status: DemoOutcome =
      parts[0] === "success" ? "SUCCEEDED" : parts[0] === "failure" ? "FAILED" : "TIMED_OUT";
    return { type: "outcome", paymentId: parts[1]!, status };
  }
  return null;
}

function outcomeQueueKey(paymentId: string, attemptNumber: number) {
  return `${paymentId}:${attemptNumber}`;
}

function assertSafeDemoTarget(input: {
  nodeEnv: string | undefined;
  databaseName: string;
  databaseHost: string;
  host: string;
}) {
  if (
    input.nodeEnv !== "development" ||
    input.databaseName !== "naitour_dev" ||
    !loopbackDatabaseHosts.has(input.databaseHost) ||
    input.host !== loopbackHost
  ) {
    throw new DemoConfigurationError(
      "The mock payment console is limited to development naitour_dev with loopback API and database hosts.",
    );
  }
}

function selfTest() {
  const paymentId = "7b40b2e5-97ba-4f54-b037-fdd707982102";
  const expected: DemoCommand[] = [
    { type: "help" },
    { type: "list" },
    { type: "inspect", paymentId },
    { type: "outcome", paymentId, status: "SUCCEEDED" },
    { type: "outcome", paymentId, status: "FAILED" },
    { type: "outcome", paymentId, status: "TIMED_OUT" },
    { type: "exit" },
  ];
  const inputs = [
    "help",
    "list",
    `pending ${paymentId}`,
    `success ${paymentId}`,
    `failure ${paymentId}`,
    `timeout ${paymentId}`,
    "exit",
  ];
  for (let index = 0; index < inputs.length; index += 1) {
    const parsed = parseCommand(inputs[index]!);
    if (JSON.stringify(parsed) !== JSON.stringify(expected[index]))
      throw new Error(`Self-test failed for command ${inputs[index]}.`);
  }
  for (const malformed of [
    "success nope",
    `success ${paymentId} SUCCEEDED`,
    `failure ${paymentId} --paid`,
    "anything",
  ]) {
    if (parseCommand(malformed) !== null)
      throw new Error("Self-test accepted an unsupported command.");
  }
  if (outcomeQueueKey(paymentId, 1) === outcomeQueueKey(paymentId, 2))
    throw new Error("Self-test did not separate payment retry attempts.");
  assertSafeDemoTarget({
    nodeEnv: "development",
    databaseName: "naitour_dev",
    databaseHost: "127.0.0.1",
    host: loopbackHost,
  });
  for (const invalid of [
    {
      nodeEnv: "production",
      databaseName: "naitour_dev",
      databaseHost: "127.0.0.1",
      host: loopbackHost,
    },
    {
      nodeEnv: "development",
      databaseName: "naitour_test",
      databaseHost: "127.0.0.1",
      host: loopbackHost,
    },
    {
      nodeEnv: "development",
      databaseName: "production",
      databaseHost: "127.0.0.1",
      host: loopbackHost,
    },
    {
      nodeEnv: "development",
      databaseName: "naitour_dev",
      databaseHost: "db.example.com",
      host: loopbackHost,
    },
    {
      nodeEnv: "development",
      databaseName: "naitour_dev",
      databaseHost: "127.0.0.1",
      host: "0.0.0.0",
    },
    {
      nodeEnv: undefined,
      databaseName: "naitour_dev",
      databaseHost: "127.0.0.1",
      host: loopbackHost,
    },
  ]) {
    try {
      assertSafeDemoTarget(invalid);
      throw new Error("Self-test accepted an unsafe runtime target.");
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === "Self-test accepted an unsafe runtime target."
      )
        throw error;
    }
  }
  console.log("Mock payment demo self-test passed (no network or database access).");
}

type DemoPaymentRow = {
  id: string;
  status: string;
  amount: { toFixed: (digits: number) => string };
  currentAttemptNumber: number;
  createdAt: Date;
  booking: { status: string; tourist: { email: string }; guide: { email: string } };
  attempts: Array<{ attemptNumber: number; status: string; providerCorrelationId: string }>;
};

async function main() {
  if (process.argv.slice(2).includes("--self-test")) {
    selfTest();
    return;
  }
  if (process.argv.length > 2)
    throw new Error("Use only --self-test or run the local console without arguments.");

  // This entrypoint is launched by the root npm script, so dotenv's default cwd-based
  // lookup would miss the API workspace configuration. Load it explicitly without
  // overriding values already supplied by the caller (for example NODE_ENV).
  config({
    path: resolve(dirname(fileURLToPath(import.meta.url)), "../../apps/api/.env"),
    quiet: true,
  });

  const { env } = await import("../../apps/api/src/config/env.ts");
  if (process.env.NODE_ENV !== "development" || env.NODE_ENV !== "development") {
    throw new DemoConfigurationError(
      "Set NODE_ENV=development to start the local mock payment console.",
    );
  }
  const [{ app }, { prisma }, { queueLocalMockOutcome }] = await Promise.all([
    import("../../apps/api/src/app.ts"),
    import("../../apps/api/src/db/prisma.ts"),
    import("../../apps/api/src/payments/provider.ts"),
  ]);

  try {
    await prisma.$connect();
    const databases = await prisma.$queryRaw<
      Array<{ databaseName: string }>
    >`SELECT current_database() AS "databaseName"`;
    const databaseName = databases[0]?.databaseName ?? "";
    const databaseHost = new URL(env.DATABASE_URL).hostname;
    assertSafeDemoTarget({
      nodeEnv: process.env.NODE_ENV,
      databaseName,
      databaseHost,
      host: loopbackHost,
    });

    const startedAt = new Date();
    const server = app.listen(env.API_PORT, loopbackHost);
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    console.log(`NaiTour local mock demo API listening on http://${loopbackHost}:${env.API_PORT}.`);
    console.log("Read-only operator console ready. Payments must be initiated in the tourist UI.");
    console.log("Only synthetic tourist accounts ending in @example.test are listed.");
    console.log("Type help for commands. No mock outcome is exposed as an HTTP endpoint.");
    const queued = new Set<string>();
    const terminal = createInterface({ input: stdin, output: stdout, prompt: "mock-demo> " });
    const whereDemoPayments = {
      createdAt: { gte: startedAt },
      booking: {
        is: {
          tourist: { is: { email: { endsWith: reservedSyntheticEmailSuffix } } },
          guide: { is: { email: { endsWith: reservedSyntheticEmailSuffix } } },
        },
      },
    };

    async function loadDemoPayment(paymentId: string): Promise<DemoPaymentRow | null> {
      if (!uuidPattern.test(paymentId)) return null;
      return prisma.payment.findFirst({
        where: { id: paymentId, ...whereDemoPayments },
        select: {
          id: true,
          status: true,
          amount: true,
          currentAttemptNumber: true,
          createdAt: true,
          booking: {
            select: {
              status: true,
              tourist: { select: { email: true } },
              guide: { select: { email: true } },
            },
          },
          attempts: {
            orderBy: { attemptNumber: "desc" },
            take: 1,
            select: { attemptNumber: true, status: true, providerCorrelationId: true },
          },
        },
      }) as Promise<DemoPaymentRow | null>;
    }

    function printDemoPayment(payment: DemoPaymentRow) {
      console.log(
        `${payment.id} · ${payment.status} · KES ${payment.amount.toFixed(2)} · attempt ${payment.currentAttemptNumber}/3 · booking ${payment.booking.status}`,
      );
    }

    const help = () => {
      console.log("Commands:");
      console.log(
        "  list                         List up to 20 synthetic payments created in this run",
      );
      console.log("  pending <payment-uuid>       Inspect a payment; no outcome is queued");
      console.log("  success <payment-uuid>       Queue a trusted simulated success");
      console.log("  failure <payment-uuid>       Queue a trusted simulated failure");
      console.log("  timeout <payment-uuid>       Queue a trusted simulated timeout");
      console.log("  exit                         Stop the local API console");
      console.log("After queueing a result, the tourist refreshes Payment Status in the browser.");
    };

    let shutdownStarted = false;
    const shutdown = () => {
      if (shutdownStarted) return;
      shutdownStarted = true;
      terminal.close();
      server.close(() => void prisma.$disconnect());
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
    terminal.prompt();
    for await (const line of terminal) {
      let command: DemoCommand | null = null;
      try {
        command = parseCommand(line);
      } catch {
        command = null;
      }
      if (!command) {
        console.log("Unsupported command. Type help.");
        terminal.prompt();
        continue;
      }
      if (command.type === "help") help();
      else if (command.type === "exit") {
        shutdown();
        break;
      } else if (command.type === "list") {
        const payments = (await prisma.payment.findMany({
          where: whereDemoPayments,
          orderBy: { createdAt: "desc" },
          take: 20,
          select: {
            id: true,
            status: true,
            amount: true,
            currentAttemptNumber: true,
            createdAt: true,
            booking: {
              select: {
                status: true,
                tourist: { select: { email: true } },
                guide: { select: { email: true } },
              },
            },
            attempts: {
              orderBy: { attemptNumber: "desc" },
              take: 1,
              select: { attemptNumber: true, status: true, providerCorrelationId: true },
            },
          },
        })) as DemoPaymentRow[];
        if (!payments.length) console.log("No eligible synthetic payments created in this run.");
        for (const payment of payments) printDemoPayment(payment);
      } else {
        const payment = await loadDemoPayment(command.paymentId);
        if (
          !payment ||
          !payment.booking.tourist.email.endsWith(reservedSyntheticEmailSuffix) ||
          !payment.booking.guide.email.endsWith(reservedSyntheticEmailSuffix)
        ) {
          console.log("Payment not found in this run's synthetic demo records.");
        } else if (command.type === "inspect") {
          printDemoPayment(payment);
        } else if (
          payment.status !== "PENDING" ||
          payment.booking.status !== "AWAITING_PAYMENT" ||
          payment.attempts[0]?.status !== "PENDING" ||
          payment.attempts[0]?.attemptNumber !== payment.currentAttemptNumber
        ) {
          console.log(
            "This payment is not eligible for a new simulated result. No outcome queued.",
          );
          printDemoPayment(payment);
        } else if (queued.has(outcomeQueueKey(payment.id, payment.currentAttemptNumber))) {
          console.log("A simulated result is already queued for this attempt in this process.");
        } else {
          queueLocalMockOutcome(payment.attempts[0].providerCorrelationId, {
            status: command.status,
          });
          queued.add(outcomeQueueKey(payment.id, payment.currentAttemptNumber));
          console.log(
            `Queued DEMO/SIMULATED ${command.status} in memory. No database row was changed.`,
          );
          console.log(
            "The tourist must refresh Payment Status in the browser for NaiTour to process it.",
          );
        }
      }
      terminal.prompt();
    }
    shutdown();
  } catch (error) {
    await prisma.$disconnect().catch(() => undefined);
    console.error(
      error instanceof DemoConfigurationError
        ? error.message
        : "The local mock console could not start. Check loopback database/API availability; configuration values were not printed.",
    );
    process.exitCode = 1;
  }
}

void main();
