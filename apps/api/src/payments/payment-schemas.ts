import { z } from "zod";

export const paymentIdempotencySchema = z.object({ idempotencyKey: z.uuid() }).strict();
export const paymentEmptyBodySchema = z.object({}).strict();
export const paymentBookingIdSchema = z.object({ bookingId: z.uuid() }).strict();
export const paymentIdSchema = z.object({ paymentId: z.uuid() }).strict();

export type PaymentIdempotencyInput = z.infer<typeof paymentIdempotencySchema>;
