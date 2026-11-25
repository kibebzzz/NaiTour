import { Router, type Response } from "express";
import { authenticate } from "../middleware/authenticate.ts";
import { authorizeRoles } from "../middleware/authorize-roles.ts";
import {
  BookingError,
  declineGuideBooking,
  getGuideBooking,
  listGuideBookings,
  proposeGuideBooking,
} from "../guide/booking-service.ts";
import {
  bookingEmptyBodySchema,
  bookingIdParamSchema,
  bookingListQuerySchema,
  guideBookingProposalSchema,
} from "../guide/booking-schemas.ts";

export const guideBookingRouter = Router();
guideBookingRouter.use(authenticate, authorizeRoles("GUIDE"));
guideBookingRouter.use((_request, response, next) => {
  response.set({ "Cache-Control": "private, no-store", Pragma: "no-cache" });
  next();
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

guideBookingRouter.get("/bookings", async (request, response) => {
  const parsed = bookingListQuerySchema.safeParse(request.query);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  response.status(200).json(await listGuideBookings(request.auth!.id, parsed.data));
});

guideBookingRouter.get("/bookings/:bookingId", async (request, response) => {
  const params = bookingIdParamSchema.safeParse(request.params);
  if (!params.success)
    return response
      .status(404)
      .json({ error: { code: "BOOKING_NOT_FOUND", message: "Booking not found." } });
  try {
    response
      .status(200)
      .json({ booking: await getGuideBooking(request.auth!.id, params.data.bookingId) });
  } catch (error) {
    if (!bookingError(response, error)) throw error;
  }
});

guideBookingRouter.post("/bookings/:bookingId/propose", async (request, response) => {
  const params = bookingIdParamSchema.safeParse(request.params);
  const body = guideBookingProposalSchema.safeParse(request.body);
  if (!params.success)
    return response
      .status(404)
      .json({ error: { code: "BOOKING_NOT_FOUND", message: "Booking not found." } });
  if (!body.success) return validationError(response, body.error.issues);
  try {
    response.status(200).json({
      booking: await proposeGuideBooking(request.auth!.id, params.data.bookingId, body.data),
    });
  } catch (error) {
    if (!bookingError(response, error)) throw error;
  }
});

guideBookingRouter.post("/bookings/:bookingId/decline", async (request, response) => {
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
      .json({ booking: await declineGuideBooking(request.auth!.id, params.data.bookingId) });
  } catch (error) {
    if (!bookingError(response, error)) throw error;
  }
});
