import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isVerifiedLocalMockOutcome,
  localMockPaymentsEnabled,
  localMockPaymentProvider,
  queueLocalMockOutcome,
} from "./provider.ts";

const correlationId = "7b40b2e5-97ba-4f54-b037-fdd707982102";

afterEach(() => vi.unstubAllEnvs());

describe("local mock payment provider", () => {
  it("acknowledges initiation as pending and emits a simulated trusted outcome only when queued", async () => {
    await expect(
      localMockPaymentProvider.initiate({
        paymentId: correlationId,
        correlationId,
        providerAttemptId: correlationId,
      }),
    ).resolves.toEqual({ acknowledged: true, simulated: true });
    await expect(
      localMockPaymentProvider.checkStatus({
        correlationId,
        expiresAt: new Date(Date.now() + 60_000),
      }),
    ).resolves.toBeNull();

    queueLocalMockOutcome(correlationId, { status: "SUCCEEDED" });
    const outcome = await localMockPaymentProvider.checkStatus({
      correlationId,
      expiresAt: new Date(Date.now() + 60_000),
    });
    expect(outcome).toMatchObject({ provider: "LOCAL_MOCK", simulated: true, status: "SUCCEEDED" });
    expect(outcome?.transactionReference).toMatch(/^MOCK-[0-9a-f-]+$/i);
    expect(isVerifiedLocalMockOutcome(outcome)).toBe(true);
    expect(isVerifiedLocalMockOutcome({ ...outcome })).toBe(false);
  });

  it("supports timeout and duplicate/out-of-order synthetic notifications without accepting arbitrary references", async () => {
    queueLocalMockOutcome(correlationId, {
      status: "FAILED",
      eventId: "7b40b2e5-97ba-4f54-b037-fdd707982103",
    });
    queueLocalMockOutcome(correlationId, {
      status: "SUCCEEDED",
      eventId: "7b40b2e5-97ba-4f54-b037-fdd707982104",
      transactionReference: "MOCK-SYNTHETIC-42",
    });
    queueLocalMockOutcome(correlationId, {
      status: "SUCCEEDED",
      eventId: "7b40b2e5-97ba-4f54-b037-fdd707982104",
      transactionReference: "MOCK-SYNTHETIC-42",
    });
    const exp = new Date(Date.now() + 60_000);
    await expect(
      localMockPaymentProvider.checkStatus({ correlationId, expiresAt: exp }),
    ).resolves.toMatchObject({ status: "FAILED" });
    await expect(
      localMockPaymentProvider.checkStatus({ correlationId, expiresAt: exp }),
    ).resolves.toMatchObject({ status: "SUCCEEDED" });
    await expect(
      localMockPaymentProvider.checkStatus({ correlationId, expiresAt: exp }),
    ).resolves.toMatchObject({ status: "SUCCEEDED" });
    expect(() =>
      queueLocalMockOutcome(correlationId, {
        status: "SUCCEEDED",
        transactionReference: "raw payload!",
      }),
    ).toThrow();
  });

  it("expires an uncompleted simulated attempt and disables mock controls in production", async () => {
    await expect(
      localMockPaymentProvider.checkStatus({ correlationId, expiresAt: new Date(0) }),
    ).resolves.toMatchObject({ status: "TIMED_OUT", simulated: true });
    vi.stubEnv("NODE_ENV", "production");
    expect(() => queueLocalMockOutcome(correlationId, { status: "SUCCEEDED" })).toThrow(
      /disabled/i,
    );
    await expect(
      localMockPaymentProvider.initiate({
        paymentId: correlationId,
        correlationId,
        providerAttemptId: correlationId,
      }),
    ).rejects.toThrow(/disabled/i);
  });

  it("keeps mock outcomes unavailable from compiled production modules despite a mis-set environment", () => {
    expect(
      localMockPaymentsEnabled(
        "development",
        "file:///srv/naitour/apps/api/dist/payments/provider.js",
      ),
    ).toBe(false);
    expect(
      localMockPaymentsEnabled("test", "file:///srv/naitour/apps/api/dist/payments/provider.js"),
    ).toBe(false);
    expect(
      localMockPaymentsEnabled(
        "development",
        "file:///workspace/naitour/apps/api/src/payments/provider.ts",
      ),
    ).toBe(true);
  });
});
