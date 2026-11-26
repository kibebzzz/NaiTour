import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { Prisma } from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";
import {
  getAdminBooking,
  getAdminPayment,
  isBookingStatus,
  isPaymentStatus,
  listAdminBookings,
  listAdminPayments,
} from "../admin/oversight.ts";
import {
  activateAdminUser,
  AdminUserManagementError,
  deactivateAdminUser,
  listAdminUsers,
} from "../admin/user-management.ts";
import { authenticate } from "../middleware/authenticate.ts";
import { authorizeRoles } from "../middleware/authorize-roles.ts";

export const adminOperationsRouter = Router();
adminOperationsRouter.use(authenticate, authorizeRoles("ADMIN"));
adminOperationsRouter.use((_request, response, next) => {
  response.set({ "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache" });
  next();
});

const uuidSchema = z.uuid();
const listSchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
    q: z.string().trim().min(1).max(100).optional(),
  })
  .strict();
const userListSchema = listSchema
  .extend({
    role: z.enum(["TOURIST", "GUIDE", "ADMIN"]).optional(),
    active: z.enum(["true", "false"]).optional(),
  })
  .strict();
const reasonSchema = z.object({ reason: z.string().trim().min(10).max(500) }).strict();
const bookingListSchema = listSchema
  .extend({
    status: z
      .enum([
        "PENDING_GUIDE",
        "AWAITING_TOURIST_CONFIRMATION",
        "AWAITING_PAYMENT",
        "CONFIRMED",
        "DECLINED",
        "CANCELLED",
        "EXPIRED",
        "BLOCKED",
      ])
      .optional(),
  })
  .strict();
const paymentListSchema = listSchema
  .extend({
    status: z.enum(["PENDING", "SUCCEEDED", "FAILED", "TIMED_OUT", "REQUIRES_REVIEW"]).optional(),
  })
  .strict();
const auditListSchema = listSchema
  .extend({
    action: z.string().trim().min(1).max(64).optional(),
    targetType: z.string().trim().min(1).max(64).optional(),
  })
  .strict();

function validationError(response: Response, issues: { path: PropertyKey[]; message: string }[]) {
  response.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: "Please check the request.",
      fields: issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
    },
  });
}

function sendOperationError(response: Response, error: unknown) {
  if (error instanceof AdminUserManagementError) {
    response.status(error.status).json({ error: { code: error.code, message: error.message } });
    return true;
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
    response.status(409).json({
      error: {
        code: "CONCURRENT_CHANGE",
        message: "A conflicting update is in progress. Refresh and try again.",
      },
    });
    return true;
  }
  return false;
}

adminOperationsRouter.get("/users", async (request, response) => {
  const parsed = userListSchema.safeParse(request.query);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  response.status(200).json(
    await listAdminUsers({
      page: parsed.data.page,
      pageSize: parsed.data.pageSize,
      q: parsed.data.q,
      role: parsed.data.role,
      isActive: parsed.data.active === undefined ? undefined : parsed.data.active === "true",
    }),
  );
});

async function changeUser(
  request: Request<{ userId: string }>,
  response: Response,
  isActive: boolean,
) {
  const id = uuidSchema.safeParse(request.params.userId);
  const body = reasonSchema.safeParse(request.body);
  if (!id.success)
    return response
      .status(404)
      .json({ error: { code: "USER_NOT_FOUND", message: "Account not found." } });
  if (!body.success) return validationError(response, body.error.issues);
  try {
    const account = isActive
      ? await activateAdminUser(id.data, request.auth!.id, body.data.reason)
      : await deactivateAdminUser(id.data, request.auth!.id, body.data.reason);
    response.status(200).json({ account });
  } catch (error) {
    if (!sendOperationError(response, error)) throw error;
  }
}

adminOperationsRouter.post("/users/:userId/deactivate", (request, response) =>
  changeUser(request, response, false),
);
adminOperationsRouter.post("/users/:userId/activate", (request, response) =>
  changeUser(request, response, true),
);

adminOperationsRouter.get("/bookings", async (request, response) => {
  const parsed = bookingListSchema.safeParse(request.query);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  const status = parsed.data.status;
  if (status && !isBookingStatus(status)) return validationError(response, []);
  response.status(200).json(await listAdminBookings({ ...parsed.data, status }));
});

adminOperationsRouter.get("/bookings/:bookingId", async (request, response) => {
  const id = uuidSchema.safeParse(request.params.bookingId);
  if (!id.success)
    return response
      .status(404)
      .json({ error: { code: "BOOKING_NOT_FOUND", message: "Booking not found." } });
  const booking = await getAdminBooking(id.data);
  if (!booking)
    return response
      .status(404)
      .json({ error: { code: "BOOKING_NOT_FOUND", message: "Booking not found." } });
  response.status(200).json({ booking });
});

adminOperationsRouter.get("/payments", async (request, response) => {
  const parsed = paymentListSchema.safeParse(request.query);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  const status = parsed.data.status;
  if (status && !isPaymentStatus(status)) return validationError(response, []);
  response.status(200).json(await listAdminPayments({ ...parsed.data, status }));
});

adminOperationsRouter.get("/payments/:paymentId", async (request, response) => {
  const id = uuidSchema.safeParse(request.params.paymentId);
  if (!id.success)
    return response
      .status(404)
      .json({ error: { code: "PAYMENT_NOT_FOUND", message: "Payment not found." } });
  const payment = await getAdminPayment(id.data);
  if (!payment)
    return response
      .status(404)
      .json({ error: { code: "PAYMENT_NOT_FOUND", message: "Payment not found." } });
  response.status(200).json({ payment });
});

adminOperationsRouter.get("/audit-events", async (request, response) => {
  const parsed = auditListSchema.safeParse(request.query);
  if (!parsed.success) return validationError(response, parsed.error.issues);
  const where = {
    ...(parsed.data.action ? { action: parsed.data.action } : {}),
    ...(parsed.data.targetType ? { targetType: parsed.data.targetType } : {}),
  };
  const [totalItems, rows] = await Promise.all([
    prisma.adminAuditEvent.count({ where }),
    prisma.adminAuditEvent.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (parsed.data.page - 1) * parsed.data.pageSize,
      take: parsed.data.pageSize,
      select: {
        id: true,
        actorUserId: true,
        action: true,
        targetType: true,
        targetId: true,
        reason: true,
        createdAt: true,
      },
    }),
  ]);
  response.status(200).json({
    items: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
    pagination: {
      page: parsed.data.page,
      pageSize: parsed.data.pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / parsed.data.pageSize),
    },
  });
});
