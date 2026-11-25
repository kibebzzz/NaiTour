import { z } from "zod";
import { BookingStatus } from "../generated/prisma/client.ts";

const decimalAmount = z
  .string()
  .regex(
    /^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/,
    "Use a non-negative KES amount with at most two decimals.",
  );

const explicitDateTime = z.string().datetime({ offset: true });

function isWithinBookingHorizon(value: string) {
  const instant = Date.parse(value);
  const now = Date.now();
  return (
    Number.isFinite(instant) &&
    instant >= now + 60 * 60 * 1000 &&
    instant <= now + 365 * 24 * 60 * 60 * 1000
  );
}

export const touristBookingCreateSchema = z
  .object({
    serviceId: z.uuid(),
    sourceRequestId: z.uuid().optional().nullable(),
    idempotencyKey: z.uuid(),
    requestedStartAt: explicitDateTime.refine(
      isWithinBookingHorizon,
      "Choose a time at least one hour from now and within the next year.",
    ),
    participantCount: z.number().int().min(1).max(10),
  })
  .strict();

export const guideBookingProposalSchema = z
  .object({
    startAt: explicitDateTime.refine(
      isWithinBookingHorizon,
      "Choose a time at least one hour from now and within the next year.",
    ),
    durationMinutes: z.number().int().min(15).max(1440),
    totalAmount: decimalAmount,
    participantCount: z.number().int().min(1).max(10),
  })
  .strict();

export const touristBookingAcceptSchema = z
  .object({ termsVersion: z.number().int().min(1) })
  .strict();

export const bookingListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
    status: z.enum(BookingStatus).optional(),
  })
  .strict();

export const bookingIdParamSchema = z.object({ bookingId: z.uuid() }).strict();

export const bookingEmptyBodySchema = z.object({}).strict();

export type TouristBookingCreateInput = z.infer<typeof touristBookingCreateSchema>;
export type GuideBookingProposalInput = z.infer<typeof guideBookingProposalSchema>;
export type TouristBookingAcceptInput = z.infer<typeof touristBookingAcceptSchema>;
export type BookingListQuery = z.infer<typeof bookingListQuerySchema>;
