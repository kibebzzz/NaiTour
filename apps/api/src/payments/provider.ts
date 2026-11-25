import { randomUUID } from "node:crypto";

export type LocalMockOutcomeStatus = "SUCCEEDED" | "FAILED" | "TIMED_OUT";

export type VerifiedLocalMockOutcome = {
  provider: "LOCAL_MOCK";
  simulated: true;
  correlationId: string;
  eventId: string;
  status: LocalMockOutcomeStatus;
  transactionReference: string | null;
  receivedAt: Date;
};

export type PaymentProviderInitiation = {
  paymentId: string;
  correlationId: string;
  providerAttemptId: string;
};

export interface PaymentProviderAdapter {
  readonly name: "LOCAL_MOCK";
  initiate(input: PaymentProviderInitiation): Promise<{ acknowledged: true; simulated: true }>;
  checkStatus(input: {
    correlationId: string;
    expiresAt: Date;
  }): Promise<VerifiedLocalMockOutcome | null>;
}

type QueuedOutcome = {
  status: LocalMockOutcomeStatus;
  eventId: string;
  transactionReference: string | null;
};

const trustedOutcomes = new WeakSet<object>();
const queuedOutcomes = new Map<string, QueuedOutcome[]>();
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const safeReferencePattern = /^[A-Za-z0-9._-]{1,80}$/;

export function localMockPaymentsEnabled(
  nodeEnv = process.env.NODE_ENV,
  moduleUrl = import.meta.url,
) {
  // API builds emit this module under dist/*.js. The local provider and outcome queue are
  // available only from the TypeScript source runtime used by dev/test, even if NODE_ENV is wrong.
  const sourceRuntime = moduleUrl.endsWith("/src/payments/provider.ts");
  return sourceRuntime && (nodeEnv === "test" || nodeEnv === "development");
}

function assertMockEnabled() {
  if (!localMockPaymentsEnabled()) {
    throw new Error("The local mock payment provider is disabled outside development and tests.");
  }
}

function verified(outcome: VerifiedLocalMockOutcome) {
  trustedOutcomes.add(outcome);
  return outcome;
}

export function isVerifiedLocalMockOutcome(value: unknown): value is VerifiedLocalMockOutcome {
  return typeof value === "object" && value !== null && trustedOutcomes.has(value);
}

/**
 * Local-only test/development control. It is deliberately not an HTTP endpoint, and production
 * builds refuse to enqueue outcomes. A client cannot submit an outcome or mark itself paid.
 */
export function queueLocalMockOutcome(
  correlationId: string,
  input: { status: LocalMockOutcomeStatus; eventId?: string; transactionReference?: string },
) {
  assertMockEnabled();
  if (!idPattern.test(correlationId)) throw new Error("Invalid local mock correlation identifier.");
  const eventId = input.eventId ?? randomUUID();
  if (!idPattern.test(eventId)) throw new Error("Invalid local mock event identifier.");
  const transactionReference =
    input.status === "SUCCEEDED" ? (input.transactionReference ?? `MOCK-${randomUUID()}`) : null;
  if (transactionReference !== null && !safeReferencePattern.test(transactionReference)) {
    throw new Error("Invalid sanitized local mock transaction reference.");
  }
  const queue = queuedOutcomes.get(correlationId) ?? [];
  queue.push({ status: input.status, eventId, transactionReference });
  queuedOutcomes.set(correlationId, queue);
}

export const localMockPaymentProvider: PaymentProviderAdapter = {
  name: "LOCAL_MOCK",

  async initiate() {
    assertMockEnabled();
    // Initiation is only an acknowledgement; it never produces a payment outcome.
    return { acknowledged: true, simulated: true };
  },

  async checkStatus({ correlationId, expiresAt }) {
    assertMockEnabled();
    const queue = queuedOutcomes.get(correlationId);
    const queued = queue?.shift();
    if (queue && queue.length === 0) queuedOutcomes.delete(correlationId);
    if (queued) {
      return verified({
        provider: "LOCAL_MOCK",
        simulated: true,
        correlationId,
        eventId: queued.eventId,
        status: queued.status,
        transactionReference: queued.transactionReference,
        receivedAt: new Date(),
      });
    }
    if (expiresAt.getTime() <= Date.now()) {
      return verified({
        provider: "LOCAL_MOCK",
        simulated: true,
        correlationId,
        eventId: `timeout-${correlationId}`,
        status: "TIMED_OUT",
        transactionReference: null,
        receivedAt: new Date(),
      });
    }
    return null;
  },
};
