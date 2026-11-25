import { Router, type Response } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { authenticate } from "../middleware/authenticate.ts";
import { authorizeRoles } from "../middleware/authorize-roles.ts";
import {
  getTouristBookingPayment,
  getTouristPayment,
  initiateTouristPayment,
  PaymentError,
} from "../payments/payment-service.ts";
import {
  paymentBookingIdSchema,
  paymentIdempotencySchema,
  paymentIdSchema,
} from "../payments/payment-schemas.ts";

export const touristPaymentRouter = Router();
touristPaymentRouter.use(authenticate, authorizeRoles("TOURIST"));
touristPaymentRouter.use((_request, response, next) => {
  response.set({ "Cache-Control": "private, no-store", Pragma: "no-cache" });
  next();
});

const paymentAccountLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 8,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (request) => `account:${request.auth?.id ?? ipKeyGenerator(request.ip ?? "")}`,
  message: { error: { code: "RATE_LIMITED", message: "Too many payment requests. Try later." } },
});
const paymentIpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 40,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many payment requests. Try later." } },
});

function validationError(response: Response, issues: { path: PropertyKey[]; message: string }[]) {
  response.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: "Please check the request fields.",
      fields: issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
    },
  });
}

function paymentError(response: Response, error: unknown) {
  if (!(error instanceof PaymentError)) return false;
  response.status(error.status).json({ error: { code: error.code, message: error.message } });
  return true;
}

touristPaymentRouter.post(
  "/bookings/:bookingId/payment",
  paymentAccountLimiter,
  paymentIpLimiter,
  async (request, response) => {
    const params = paymentBookingIdSchema.safeParse(request.params);
    const body = paymentIdempotencySchema.safeParse(request.body);
    if (!params.success) return validationError(response, params.error.issues);
    if (!body.success) return validationError(response, body.error.issues);
    try {
      const result = await initiateTouristPayment(
        request.auth!.id,
        params.data.bookingId,
        body.data.idempotencyKey,
      );
      response.status(result.replayed ? 200 : 201).json(result);
    } catch (error) {
      if (!paymentError(response, error)) throw error;
    }
  },
);

touristPaymentRouter.get("/bookings/:bookingId/payment", async (request, response) => {
  const params = paymentBookingIdSchema.safeParse(request.params);
  if (!params.success)
    return response
      .status(404)
      .json({ error: { code: "PAYMENT_NOT_FOUND", message: "Payment not found." } });
  try {
    response
      .status(200)
      .json({ payment: await getTouristBookingPayment(request.auth!.id, params.data.bookingId) });
  } catch (error) {
    if (!paymentError(response, error)) throw error;
  }
});

touristPaymentRouter.get("/payments/:paymentId", async (request, response) => {
  const params = paymentIdSchema.safeParse(request.params);
  if (!params.success)
    return response
      .status(404)
      .json({ error: { code: "PAYMENT_NOT_FOUND", message: "Payment not found." } });
  try {
    response
      .status(200)
      .json({ payment: await getTouristPayment(request.auth!.id, params.data.paymentId) });
  } catch (error) {
    if (!paymentError(response, error)) throw error;
  }
});
