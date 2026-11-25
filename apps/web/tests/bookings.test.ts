import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { afterEach, describe, it } from "node:test";
import {
  acceptTouristBookingProposal,
  BookingApiError,
  bookingStatuses,
  buildBookingQuery,
  cancelTouristBooking,
  createTouristBooking,
  declineGuideBooking,
  fetchGuideBooking,
  fetchGuideBookings,
  fetchTouristBooking,
  fetchTouristBookings,
  proposeGuideBooking,
} from "../src/api/bookings.ts";
import {
  fetchTouristBookingPayment,
  initiateTouristPayment,
  PaymentApiError,
  paymentStatuses,
  type TouristPayment,
} from "../src/api/payments.ts";
import { setAuthSession, type AuthSession } from "../src/api/session.ts";
import {
  bookingQuoteDisplay,
  bookingStatusLabel,
  canGuideDeclineBooking,
  canGuideProposeBooking,
  canTouristAcceptProposal,
  canTouristCancelBooking,
  formatKesAmount,
  formatNairobiDateTime,
  nairobiBookingTimeBounds,
  nairobiDateTimeInputValue,
  parseNairobiDateTimeInput,
  validateNairobiBookingTime,
} from "../src/views/bookings-ux.ts";
import {
  canInitiateSimulatedPayment,
  clearPaymentIdempotencyKey,
  getPaymentIdempotencyKey,
  nextPaymentAttemptNumber,
  shouldLoadSimulatedPayment,
  shouldShowSimulatedPayment,
  simulatedPaymentStatusLabel,
} from "../src/views/payment-ux.ts";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
  setAuthSession(null);
});

const touristSession: AuthSession = {
  accessToken: "booking-test-token",
  user: {
    id: "tourist-id",
    email: "tourist@example.test",
    role: "TOURIST",
    profile: { displayName: "Tourist" },
  },
};
const guideSession: AuthSession = {
  accessToken: "guide-test-token",
  user: {
    id: "guide-id",
    email: "guide@example.test",
    role: "GUIDE",
    profile: { displayName: "Guide" },
  },
};
const ids = {
  booking: "6c2e6a1f-9e4f-4cd0-8f31-6a295516624c",
  service: "73a1b92c-0d53-4b18-bc60-30129aec37d8",
  payment: "26d6a15a-c79c-4622-9a37-adad1a3e8b23",
};

function paymentResponse(status: TouristPayment["status"] = "PENDING", attemptNumber = 1) {
  return {
    id: ids.payment,
    bookingId: ids.booking,
    status,
    amount: "4500.35",
    currency: "KES",
    termsVersion: 2,
    currentAttemptNumber: attemptNumber,
    mode: "SIMULATED",
    attempts: [
      {
        attemptNumber,
        status,
        amount: "4500.35",
        currency: "KES",
        termsVersion: 2,
        initiatedAt: "2026-11-25T08:00:00.000Z",
        outcomeReceivedAt: status === "PENDING" ? null : "2026-11-25T08:01:00.000Z",
        completedAt: status === "PENDING" ? null : "2026-11-25T08:01:00.000Z",
      },
    ],
    events: [],
    createdAt: "2026-11-25T08:00:00.000Z",
    updatedAt: "2026-11-25T08:01:00.000Z",
    providerCorrelationId: "must never be exposed by the client",
    providerAttemptId: "must never be exposed by the client",
    transactionReference: "must never be exposed by the client",
  };
}

const acceptedPaidBooking = {
  ...bookingResponse(),
  status: "AWAITING_PAYMENT",
  proposedTerms: { ...bookingResponse().proposedTerms!, accepted: true },
} as unknown as import("../src/api/bookings.ts").Booking;

// Mirrors booking-service.ts toBookingView() and the role-specific participant allowlist.
function bookingResponse(
  viewer: "TOURIST" | "GUIDE" = "TOURIST",
  overrides: Record<string, unknown> = {},
) {
  return {
    id: ids.booking,
    status: "AWAITING_TOURIST_CONFIRMATION",
    requestedStartAt: "2027-01-22T06:30:00.000Z",
    requestedParticipantCount: 2,
    service: {
      id: ids.service,
      title: "Nairobi heritage walk",
      revision: 4,
      serviceArea: "Museum Hill",
      listedPrice: null,
      currency: "KES",
      privateReviewNote: "must not pass through the client allowlist",
    },
    ...(viewer === "TOURIST"
      ? { guide: { displayName: "Local guide", email: "private@example.test" } }
      : { tourist: { displayName: "Test tourist", phone: "+254700000000" } }),
    proposedTerms: {
      startAt: "2027-01-22T07:30:00.000Z",
      durationMinutes: 120,
      totalAmount: "4500.00",
      participantCount: 2,
      currency: "KES",
      termsVersion: 2,
      expiresAt: "2027-01-20T10:00:00.000Z",
      accepted: false,
    },
    confirmedAt: null,
    declinedAt: null,
    cancelledAt: null,
    blockedAt: null,
    notice: null,
    events: [
      {
        type: "CREATED",
        actor: "TOURIST",
        fromStatus: null,
        toStatus: "PENDING_GUIDE",
        termsVersion: 0,
        createdAt: "2027-01-19T08:00:00.000Z",
        actorUserId: "private-actor-id",
      },
      {
        type: "GUIDE_PROPOSED",
        actor: "GUIDE",
        fromStatus: "PENDING_GUIDE",
        toStatus: "AWAITING_TOURIST_CONFIRMATION",
        termsVersion: 2,
        createdAt: "2027-01-19T09:00:00.000Z",
      },
    ],
    createdAt: "2027-01-19T08:00:00.000Z",
    updatedAt: "2027-01-19T09:00:00.000Z",
    privateReviewerNote: "must not pass through the client allowlist",
    verificationDocumentKey: "private-storage-key",
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("simulated payment API and booking UI rules", () => {
  it("initiates only with the idempotency key and parses the backend's simulated payment contract", async () => {
    setAuthSession(touristSession);
    const requests: Array<{ url: string; method: string; body: unknown; authorization: string }> =
      [];
    globalThis.fetch = async (input, init) => {
      requests.push({
        url: String(input),
        method: String(init?.method ?? "GET"),
        body: init?.body ? JSON.parse(String(init.body)) : null,
        authorization: new Headers(init?.headers).get("Authorization") ?? "",
      });
      return jsonResponse({ payment: paymentResponse("PENDING"), replayed: false }, 201);
    };
    const result = await initiateTouristPayment(
      ids.booking,
      "b30d9a7b-581e-41a9-b20f-9fdc92fb5201",
    );
    assert.deepEqual(requests[0], {
      url: `/api/v1/tourist/bookings/${ids.booking}/payment`,
      method: "POST",
      body: { idempotencyKey: "b30d9a7b-581e-41a9-b20f-9fdc92fb5201" },
      authorization: "Bearer booking-test-token",
    });
    assert.equal(result.payment.status, "PENDING");
    assert.equal(result.payment.amount, "4500.35");
    assert.equal(result.payment.mode, "SIMULATED");
    assert.equal(result.replayed, false);
    assert.equal("providerCorrelationId" in result.payment, false);
    assert.equal("providerAttemptId" in result.payment, false);
    assert.equal("transactionReference" in result.payment, false);
  });

  it("reads each supported status from the exact status endpoint and rejects malformed responses", async () => {
    setAuthSession(touristSession);
    const paths: string[] = [];
    const statuses = ["SUCCEEDED", "FAILED", "TIMED_OUT", "REQUIRES_REVIEW"] as const;
    globalThis.fetch = async (input) => {
      paths.push(String(input));
      const current = statuses[paths.length - 1]!;
      return jsonResponse({ payment: paymentResponse(current as TouristPayment["status"]) });
    };
    assert.equal((await fetchTouristBookingPayment(ids.booking)).status, "SUCCEEDED");
    assert.equal((await fetchTouristBookingPayment(ids.booking)).status, "FAILED");
    assert.equal((await fetchTouristBookingPayment(ids.booking)).status, "TIMED_OUT");
    assert.equal((await fetchTouristBookingPayment(ids.booking)).status, "REQUIRES_REVIEW");
    assert.deepEqual(paths, Array(4).fill(`/api/v1/tourist/bookings/${ids.booking}/payment`));
    assert.deepEqual(paymentStatuses, [
      "PENDING",
      "SUCCEEDED",
      "FAILED",
      "TIMED_OUT",
      "REQUIRES_REVIEW",
    ]);

    globalThis.fetch = async () =>
      jsonResponse({ payment: { ...paymentResponse(), mode: "LIVE" } });
    await assert.rejects(
      fetchTouristBookingPayment(ids.booking),
      (error: unknown) => error instanceof PaymentApiError && error.code === "INVALID_RESPONSE",
    );
  });

  it("surfaces backend initiation failures rather than pretending an attempt succeeded", async () => {
    setAuthSession(touristSession);
    globalThis.fetch = async () =>
      jsonResponse({ error: { code: "PAYMENT_RETRY_LIMIT", message: "No attempts remain." } }, 429);
    await assert.rejects(
      initiateTouristPayment(ids.booking, "b30d9a7b-581e-41a9-b20f-9fdc92fb5201"),
      (error: unknown) =>
        error instanceof PaymentApiError &&
        error.status === 429 &&
        error.message === "No attempts remain.",
    );
  });

  it("keeps request keys stable per booking attempt and rotates only for backend-permitted retries", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => void values.delete(key),
    };
    const first = getPaymentIdempotencyKey(ids.booking, 1, storage);
    assert.equal(getPaymentIdempotencyKey(ids.booking, 1, storage), first);
    const retry = getPaymentIdempotencyKey(ids.booking, 2, storage);
    assert.notEqual(retry, first);
    clearPaymentIdempotencyKey(ids.booking, 1, storage);
    assert.notEqual(getPaymentIdempotencyKey(ids.booking, 1, storage), first);

    const payment = (status: TouristPayment["status"], attempt: number) =>
      ({ ...paymentResponse(status, attempt) }) as TouristPayment;
    assert.equal(canInitiateSimulatedPayment(acceptedPaidBooking, null), true);
    assert.equal(canInitiateSimulatedPayment(acceptedPaidBooking, payment("PENDING", 1)), false);
    assert.equal(canInitiateSimulatedPayment(acceptedPaidBooking, payment("FAILED", 1)), true);
    assert.equal(canInitiateSimulatedPayment(acceptedPaidBooking, payment("TIMED_OUT", 2)), true);
    assert.equal(canInitiateSimulatedPayment(acceptedPaidBooking, payment("FAILED", 3)), false);
    assert.equal(
      canInitiateSimulatedPayment(acceptedPaidBooking, payment("REQUIRES_REVIEW", 1)),
      false,
    );
    assert.equal(canInitiateSimulatedPayment(acceptedPaidBooking, payment("SUCCEEDED", 1)), false);
    assert.equal(nextPaymentAttemptNumber(payment("FAILED", 2)), 3);

    const free = {
      ...acceptedPaidBooking,
      proposedTerms: { ...acceptedPaidBooking.proposedTerms!, totalAmount: "0.00" },
    };
    const unaccepted = {
      ...acceptedPaidBooking,
      proposedTerms: { ...acceptedPaidBooking.proposedTerms!, accepted: false },
    };
    assert.equal(canInitiateSimulatedPayment(free, null), false);
    assert.equal(canInitiateSimulatedPayment(unaccepted, null), false);
    assert.equal(shouldLoadSimulatedPayment(acceptedPaidBooking), true);
    assert.equal(shouldShowSimulatedPayment(acceptedPaidBooking), true);
    assert.equal(
      shouldShowSimulatedPayment(
        { ...acceptedPaidBooking, status: "CONFIRMED" },
        payment("SUCCEEDED", 1),
      ),
      true,
    );
    for (const status of paymentStatuses)
      assert.match(simulatedPaymentStatusLabel[status], /simulated|pending/i);
  });

  it("wires the payment section only into the actual TOURIST booking detail route", async () => {
    const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
    const page = await readFile(
      new URL("../src/views/TouristBookings.tsx", import.meta.url),
      "utf8",
    );
    assert.match(app, /requiredRole="TOURIST"[\s\S]*?<TouristBookingsPage/);
    assert.match(page, /Initiate Simulated Payment/);
    assert.match(page, /Refresh Payment Status/);
    assert.match(page, /shouldShowSimulatedPayment\(booking, payment\)/);
    assert.match(page, /The trusted local demo outcome is verified/);
    assert.match(page, /three-attempt limit has been reached/);
    assert.match(page, /not a genuine M-Pesa transaction/);
    assert.match(page, /not confirmed/);
  });
});

describe("booking API client", () => {
  it("builds bounded status filters and supports every backend status including BLOCKED", () => {
    const query = buildBookingQuery({ page: 2, pageSize: 10, status: "BLOCKED" });
    assert.equal(query.get("page"), "2");
    assert.equal(query.get("pageSize"), "10");
    assert.equal(query.get("status"), "BLOCKED");
    const bounded = buildBookingQuery({ page: 5000, pageSize: 200 });
    assert.equal(bounded.get("page"), "1000");
    assert.equal(bounded.get("pageSize"), "50");
    assert.deepEqual(bookingStatuses, [
      "PENDING_GUIDE",
      "AWAITING_TOURIST_CONFIRMATION",
      "AWAITING_PAYMENT",
      "CONFIRMED",
      "DECLINED",
      "CANCELLED",
      "EXPIRED",
      "BLOCKED",
    ]);
  });

  it("creates a booking using the exact tourist endpoint, idempotency key, and Nairobi ISO instant", async () => {
    setAuthSession(touristSession);
    let url = "";
    let method = "";
    let body = "";
    let authorization = "";
    const booking = bookingResponse();
    globalThis.fetch = async (input, init) => {
      url = String(input);
      method = String(init?.method);
      body = String(init?.body);
      authorization = new Headers(init?.headers).get("Authorization") ?? "";
      return jsonResponse({ booking, replayed: false }, 201);
    };
    const result = await createTouristBooking({
      serviceId: ids.service,
      idempotencyKey: "b30d9a7b-581e-41a9-b20f-9fdc92fb5201",
      requestedStartAt: "2027-01-22T06:30:00.000Z",
      participantCount: 2,
    });
    assert.equal(url, "/api/v1/tourist/bookings");
    assert.equal(method, "POST");
    assert.deepEqual(JSON.parse(body), {
      serviceId: ids.service,
      idempotencyKey: "b30d9a7b-581e-41a9-b20f-9fdc92fb5201",
      requestedStartAt: "2027-01-22T06:30:00.000Z",
      participantCount: 2,
    });
    assert.equal(authorization, "Bearer booking-test-token");
    assert.equal(result.booking.proposedTerms?.termsVersion, 2);
    assert.equal(result.replayed, false);
    assert.equal("privateReviewerNote" in result.booking, false);
    assert.equal("verificationDocumentKey" in result.booking, false);
    assert.equal("privateReviewNote" in result.booking.service, false);
    assert.equal("email" in (result.booking.guide ?? {}), false);
    assert.equal("actorUserId" in result.booking.events[0]!, false);
  });

  it("reads participant-scoped list and detail contracts for tourist and guide sessions", async () => {
    let requested: string[] = [];
    setAuthSession(touristSession);
    globalThis.fetch = async (input) => {
      const path = String(input);
      requested.push(path);
      return path.includes("?")
        ? jsonResponse({
            bookings: [bookingResponse()],
            pagination: { page: 1, pageSize: 10, totalItems: 1, totalPages: 1 },
          })
        : jsonResponse({ booking: bookingResponse() });
    };
    const touristPage = await fetchTouristBookings({
      page: 1,
      pageSize: 10,
      status: "AWAITING_TOURIST_CONFIRMATION",
    });
    assert.equal(touristPage.bookings[0]?.service.title, "Nairobi heritage walk");
    assert.equal(touristPage.pagination.totalItems, 1);
    await fetchTouristBooking(ids.booking);
    assert.ok(requested.some((path) => path.startsWith("/api/v1/tourist/bookings?")));

    requested = [];
    setAuthSession(guideSession);
    globalThis.fetch = async (input) => {
      const path = String(input);
      requested.push(path);
      return path.includes("?")
        ? jsonResponse({
            bookings: [bookingResponse("GUIDE")],
            pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
          })
        : jsonResponse({ booking: bookingResponse("GUIDE") });
    };
    const guidePage = await fetchGuideBookings({ status: "BLOCKED" });
    assert.equal(guidePage.bookings[0]?.tourist?.displayName, "Test tourist");
    await fetchGuideBooking(ids.booking);
    assert.ok(requested.every((path) => path.startsWith("/api/v1/guide/bookings")));
    assert.equal("phone" in (guidePage.bookings[0]?.tourist ?? {}), false);
  });

  it("sends exact proposal versions, revisions, cancellation and decline payloads", async () => {
    const calls: Array<{ url: string; method: string; body: unknown }> = [];
    globalThis.fetch = async (input, init) => {
      calls.push({
        url: String(input),
        method: String(init?.method),
        body: JSON.parse(String(init?.body ?? "{}")),
      });
      const viewer = String(input).startsWith("/api/v1/guide/") ? "GUIDE" : "TOURIST";
      return jsonResponse({ booking: bookingResponse(viewer) });
    };
    setAuthSession(guideSession);
    await proposeGuideBooking(ids.booking, {
      startAt: "2027-01-22T07:30:00.000Z",
      durationMinutes: 120,
      totalAmount: "4500.00",
      participantCount: 2,
    });
    await declineGuideBooking(ids.booking);
    setAuthSession(touristSession);
    await acceptTouristBookingProposal(ids.booking, 2);
    await cancelTouristBooking(ids.booking);
    assert.deepEqual(calls, [
      {
        url: `/api/v1/guide/bookings/${ids.booking}/propose`,
        method: "POST",
        body: {
          startAt: "2027-01-22T07:30:00.000Z",
          durationMinutes: 120,
          totalAmount: "4500.00",
          participantCount: 2,
        },
      },
      { url: `/api/v1/guide/bookings/${ids.booking}/decline`, method: "POST", body: {} },
      {
        url: `/api/v1/tourist/bookings/${ids.booking}/accept-proposal`,
        method: "POST",
        body: { termsVersion: 2 },
      },
      { url: `/api/v1/tourist/bookings/${ids.booking}/cancel`, method: "POST", body: {} },
    ]);
  });

  it("rejects malformed statuses and incomplete responses, and surfaces API validation errors", async () => {
    setAuthSession(touristSession);
    globalThis.fetch = async () =>
      jsonResponse({ booking: bookingResponse("TOURIST", { status: "PAID" }) });
    await assert.rejects(
      fetchTouristBooking(ids.booking),
      (error: unknown) => error instanceof BookingApiError && error.code === "INVALID_RESPONSE",
    );
    globalThis.fetch = async () =>
      jsonResponse(
        { error: { code: "VALIDATION_ERROR", message: "Requested time is invalid." } },
        400,
      );
    await assert.rejects(
      createTouristBooking({
        serviceId: ids.service,
        idempotencyKey: "b30d9a7b-581e-41a9-b20f-9fdc92fb5201",
        requestedStartAt: "invalid",
        participantCount: 11,
      }),
      (error: unknown) =>
        error instanceof BookingApiError &&
        error.status === 400 &&
        error.message === "Requested time is invalid.",
    );
  });
});

describe("booking UI rules and Nairobi time", () => {
  it("converts the Nairobi wall-clock input to an unambiguous UTC instant", () => {
    assert.equal(
      parseNairobiDateTimeInput("2027-01-22T09:30")?.toISOString(),
      "2027-01-22T06:30:00.000Z",
    );
    assert.equal(
      nairobiDateTimeInputValue(new Date("2027-01-22T06:30:00.000Z")),
      "2027-01-22T09:30",
    );
    assert.match(formatNairobiDateTime("2027-01-22T06:30:00.000Z"), /22/);
    assert.equal(parseNairobiDateTimeInput("2027-02-30T09:30"), null);
  });

  it("enforces the one-hour lead and one-year horizon, and formats missing price separately from zero", () => {
    const now = new Date("2026-11-25T08:00:00.000Z");
    assert.deepEqual(nairobiBookingTimeBounds(now), {
      min: "2026-11-25T12:00",
      max: "2027-11-25T11:00",
    });
    assert.equal(validateNairobiBookingTime("2026-11-25T11:59", now).valid, false);
    assert.deepEqual(validateNairobiBookingTime("2026-11-25T12:00", now), {
      valid: true,
      iso: "2026-11-25T09:00:00.000Z",
    });
    assert.equal(formatKesAmount(null), "Not listed");
    assert.equal(formatKesAmount("0.00"), "KES 0.00");
    assert.deepEqual(bookingQuoteDisplay({ service: { listedPrice: null }, proposedTerms: null }), {
      label: "Listed service price (reference only)",
      value: "Not listed",
    });
    assert.deepEqual(
      bookingQuoteDisplay({
        service: { listedPrice: "0.00" },
        proposedTerms: { totalAmount: "1250.50" },
      }),
      { label: "Guide's proposed total", value: "KES 1250.50" },
    );
  });

  it("allows only backend-supported actions for each status, including BLOCKED", () => {
    assert.equal(
      canTouristAcceptProposal({
        status: "AWAITING_TOURIST_CONFIRMATION",
        proposedTerms: { accepted: false },
      }),
      true,
    );
    assert.equal(
      canTouristAcceptProposal({ status: "AWAITING_PAYMENT", proposedTerms: { accepted: true } }),
      false,
    );
    assert.equal(canTouristCancelBooking("BLOCKED"), true);
    assert.equal(canTouristCancelBooking("DECLINED"), false);
    assert.equal(canGuideProposeBooking("PENDING_GUIDE"), true);
    assert.equal(canGuideProposeBooking("AWAITING_TOURIST_CONFIRMATION"), true);
    assert.equal(canGuideProposeBooking("BLOCKED"), false);
    assert.equal(canGuideDeclineBooking("PENDING_GUIDE"), true);
    assert.equal(canGuideDeclineBooking("AWAITING_TOURIST_CONFIRMATION"), false);
    assert.match(bookingStatusLabel("AWAITING_PAYMENT"), /not confirmed/i);
    assert.match(bookingStatusLabel("BLOCKED"), /eligibility/i);
  });

  it("wires tourist service booking, separate inquiry, role-gated routes and navigation through the real app", async () => {
    const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
    const service = await readFile(
      new URL("../src/views/GuideServiceDiscovery.tsx", import.meta.url),
      "utf8",
    );
    const form = await readFile(
      new URL("../src/views/TouristBookingRequest.tsx", import.meta.url),
      "utf8",
    );
    const touristPage = await readFile(
      new URL("../src/views/TouristBookings.tsx", import.meta.url),
      "utf8",
    );
    const guidePage = await readFile(
      new URL("../src/views/GuideBookings.tsx", import.meta.url),
      "utf8",
    );
    assert.match(service, /<TouristBookingRequest[\s\S]*?serviceId=\{service\.id\}/);
    assert.match(service, /Request booking/);
    assert.match(service, /Send a separate inquiry/);
    assert.match(form, /Sign in to request a booking/);
    assert.match(form, /Create a tourist account/);
    assert.match(form, /Africa\/Nairobi/);
    assert.ok(
      app.includes(String.raw`const touristBookingMatch = path.match(/^\/tourist\/bookings`),
    );
    assert.match(app, /requiredRole="TOURIST"[\s\S]*?<TouristBookingsPage/);
    assert.ok(app.includes(String.raw`const guideBookingMatch = path.match(/^\/guide\/bookings`));
    assert.match(app, /requiredRole="GUIDE"[\s\S]*?<GuideBookingsPage/);
    assert.match(app, /href: "\/guide\/bookings"/);
    assert.match(app, /onNavigate\("\/tourist\/bookings"\)/);
    assert.match(touristPage, /termsVersion/);
    assert.match(touristPage, /AWAITING_PAYMENT/);
    assert.match(guidePage, /whole booking/);
    assert.match(guidePage, /tourist must review and accept those exact terms/i);
    assert.match(guidePage, /AWAITING_PAYMENT/);
  });
});
