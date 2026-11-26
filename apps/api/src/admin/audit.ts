import type { Prisma } from "../generated/prisma/client.ts";
import { prisma } from "../db/prisma.ts";

export type AdminAuditInput = {
  actorUserId: string;
  action: string;
  targetType: string;
  targetId: string;
  reason?: string | null;
};

export async function writeAdminAuditEvent(
  client: Pick<Prisma.TransactionClient, "adminAuditEvent"> | typeof prisma,
  input: AdminAuditInput,
) {
  return client.adminAuditEvent.create({
    data: {
      actorUserId: input.actorUserId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      reason: input.reason ?? undefined,
    },
  });
}
