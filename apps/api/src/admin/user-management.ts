import { Prisma } from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";
import { writeAdminAuditEvent } from "./audit.ts";

export class AdminUserManagementError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "AdminUserManagementError";
    this.status = status;
    this.code = code;
  }
}

function isTransactionWriteConflict(error: unknown) {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === "P2034") return true;
  if (error.code !== "P2010") return false;

  const adapterError = error.meta?.driverAdapterError as
    { cause?: { kind?: unknown; originalCode?: unknown } } | undefined;
  return (
    adapterError?.cause?.kind === "TransactionWriteConflict" ||
    adapterError?.cause?.originalCode === "40001" ||
    adapterError?.cause?.originalCode === "40P01"
  );
}

export type AdminUserListInput = {
  page: number;
  pageSize: number;
  q?: string;
  role?: "TOURIST" | "GUIDE" | "ADMIN";
  isActive?: boolean;
};

function emailHint(email: string) {
  const separator = email.indexOf("@");
  if (separator < 1) return "Account email on file";
  return `${email.slice(0, 1)}***${email.slice(separator)}`;
}

export async function listAdminUsers(input: AdminUserListInput) {
  const hasUuidQuery =
    input.q !== undefined &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.q);
  const where: Prisma.UserWhereInput = {
    ...(input.role ? { role: input.role } : {}),
    ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
    ...(input.q
      ? {
          OR: [
            { email: { contains: input.q, mode: "insensitive" } },
            ...(hasUuidQuery ? [{ id: { equals: input.q! } }] : []),
            { guideProfile: { is: { displayName: { contains: input.q, mode: "insensitive" } } } },
          ],
        }
      : {}),
  };
  const [totalItems, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
      select: {
        id: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        guideProfile: { select: { displayName: true, verificationStatus: true } },
        touristProfile: { select: { displayName: true } },
      },
    }),
  ]);

  return {
    items: users.map((user) => ({
      id: user.id,
      emailHint: emailHint(user.email),
      role: user.role,
      isActive: user.isActive,
      displayName: user.guideProfile?.displayName ?? user.touristProfile?.displayName ?? null,
      guideVerificationStatus: user.guideProfile?.verificationStatus ?? null,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    })),
    pagination: {
      page: input.page,
      pageSize: input.pageSize,
      totalItems,
      totalPages: Math.ceil(totalItems / input.pageSize),
    },
  };
}

async function changeAccountStatus(
  targetUserId: string,
  actorUserId: string,
  isActive: boolean,
  reason: string,
) {
  try {
    return await prisma.$transaction(
      async (transaction) => {
        if (!isActive) {
          // Serialize all administrator deactivations against the active ADMIN set.
          // Concurrent attempts may fail serialization, which is returned as a safe conflict.
          await transaction.$queryRaw<Array<{ id: string }>>(
            Prisma.sql`SELECT "id" FROM "users" WHERE "role" = 'ADMIN' AND "is_active" = true ORDER BY "id" FOR UPDATE`,
          );
        }

        const [actor, target] = await Promise.all([
          transaction.user.findUnique({
            where: { id: actorUserId },
            select: { id: true, role: true, isActive: true },
          }),
          transaction.user.findUnique({
            where: { id: targetUserId },
            select: { id: true, role: true, isActive: true },
          }),
        ]);
        if (!actor || actor.role !== "ADMIN" || !actor.isActive) {
          throw new AdminUserManagementError(
            403,
            "ADMIN_REQUIRED",
            "Administrator access is required.",
          );
        }
        if (!target) {
          throw new AdminUserManagementError(404, "USER_NOT_FOUND", "Account not found.");
        }
        if (!isActive && actorUserId === targetUserId) {
          throw new AdminUserManagementError(
            409,
            "SELF_DEACTIVATION_BLOCKED",
            "You cannot deactivate your own account.",
          );
        }
        if (target.isActive === isActive) {
          throw new AdminUserManagementError(
            409,
            "ACCOUNT_STATE_CHANGED",
            "The account status has changed. Refresh and try again.",
          );
        }

        if (!isActive && target.role === "ADMIN") {
          const activeAdmins = await transaction.user.count({
            where: { role: "ADMIN", isActive: true },
          });
          if (activeAdmins <= 1) {
            throw new AdminUserManagementError(
              409,
              "LAST_ADMIN_REQUIRED",
              "The last active administrator cannot be deactivated.",
            );
          }
        }

        const updated = await transaction.user.updateMany({
          where: { id: targetUserId, isActive: target.isActive },
          data: { isActive },
        });
        if (updated.count !== 1) {
          throw new AdminUserManagementError(
            409,
            "ACCOUNT_STATE_CHANGED",
            "The account status has changed. Refresh and try again.",
          );
        }
        if (!isActive) {
          await transaction.authSession.updateMany({
            where: { userId: targetUserId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
        await writeAdminAuditEvent(transaction, {
          actorUserId,
          action: isActive ? "ACCOUNT_ACTIVATED" : "ACCOUNT_DEACTIVATED",
          targetType: "USER",
          targetId: targetUserId,
          reason,
        });
        return { id: targetUserId, role: target.role, isActive };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error) {
    if (error instanceof AdminUserManagementError) throw error;
    if (isTransactionWriteConflict(error)) {
      throw new AdminUserManagementError(
        409,
        "CONCURRENT_ACCOUNT_CHANGE",
        "Another account status change is in progress. Refresh and try again.",
      );
    }
    throw error;
  }
}

export function deactivateAdminUser(targetUserId: string, actorUserId: string, reason: string) {
  return changeAccountStatus(targetUserId, actorUserId, false, reason);
}

export function activateAdminUser(targetUserId: string, actorUserId: string, reason: string) {
  return changeAccountStatus(targetUserId, actorUserId, true, reason);
}
