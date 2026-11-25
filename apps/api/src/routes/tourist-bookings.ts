import { Router, type Response } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { authenticate } from "../middleware/authenticate.ts";
import { authorizeRoles } from "../middleware/authorize-roles.ts";
import {
  acceptGuideProposal,
  BookingError,
  cancelTouristBooking,
  createTouristBooking,
  getTouristBooking,
  listTouristBookings,
} from "../guide/booking-service.ts";
import {
  bookingEmptyBodySchema,
  bookingIdParamSchema,
  bookingListQuerySchema,
  touristBookingAcceptSchema,
  touristBookingCreateSchema,
} from "../guide/booking-schemas.ts";

export const touristBookingRouter = Router();
touristBookingRouter.use(authenticate, authorizeRoles("TOURIST"));
touristBookingRouter.use((_request, response, next) => {
  response.set({ "Cache-Control": "private, no-store", Pragma: "no-cache" });
  next();
});

const bookingAccountLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (request) => `account:${request.auth?.id ?? ipKeyGenerator(request.ip ?? "")}`,
  message: { error: { code: "RATE_LIMITED", message: "Too many requests. Try again later." } },
});
const bookingIpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 40,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many requests. Try again later." } },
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

function bookingError(response: Response, error: unknown) {
  if (!(error instanceof BookingError)) return false;
  response.status(error.status).json({ error: { code: error.code, message: error.message } });
  return true;
}

touristBookingRouter.post(
  "/bookings",
  bookingAccountLimiter,
  bookingIpLimiter,
  async (request, response) => {
    const parsed = touristBookingCreateSchema.safeParse(request.body);
    if (!parsed.success) return validationError(response, parsed.error.issues);
    try {
      const result = await createTouristBooking(request.auth!.id, parsed.data);
      response.status(result.replayed ? 200 : 201).json(result);
    } catch (error) {
      if (!bookingError(response, error)) throw error;
    }
  },
);

touristBookingRouter.get("/bookings", async (request, response) => {
  const parsed = bookingListQuerySchema.safeParse(request.query);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  response.status(200).json(await listTouristBookings(request.auth!.id, parsed.data));
});

touristBookingRouter.get("/bookings/:bookingId", async (request, response) => {
  const params = bookingIdParamSchema.safeParse(request.params);
  if (!params.success)
    return response
      .status(404)
      .json({ error: { code: "BOOKING_NOT_FOUND", message: "Booking not found." } });
  try {
    response
      .status(200)
      .json({ booking: await getTouristBooking(request.auth!.id, params.data.bookingId) });
  } catch (error) {
    if (!bookingError(response, error)) throw error;
  }
});

touristBookingRouter.post("/bookings/:bookingId/accept-proposal", async (request, response) => {
  const params = bookingIdParamSchema.safeParse(request.params);
  const body = touristBookingAcceptSchema.safeParse(request.body);
  if (!params.success)
    return response
      .status(404)
      .json({ error: { code: "BOOKING_NOT_FOUND", message: "Booking not found." } });
  if (!body.success) return validationError(response, body.error.issues);
  try {
    response.status(200).json({
      booking: await acceptGuideProposal(request.auth!.id, params.data.bookingId, body.data),
    });
  } catch (error) {
    if (!bookingError(response, error)) throw error;
  }
});

touristBookingRouter.post("/bookings/:bookingId/cancel", async (request, response) => {
  const params = bookingIdParamSchema.safeParse(request.params);
  const body = bookingEmptyBodySchema.safeParse(request.body ?? {});
  if (!params.success)
    return response
      .status(404)
      .json({ error: { code: "BOOKING_NOT_FOUND", message: "Booking not found." } });
  if (!body.success) return validationError(response, body.error.issues);
  try {
    response
      .status(200)
      .json({ booking: await cancelTouristBooking(request.auth!.id, params.data.bookingId) });
  } catch (error) {
    if (!bookingError(response, error)) throw error;
  }
});
