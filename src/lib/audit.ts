import type { Prisma } from "@prisma/client";
import type { Access } from "./access";

type Named = { firstName: string; lastName: string };
export const fullName = (p: Named) => `${p.firstName} ${p.lastName}`;

/** Aenderung an Konten, Rollen oder Rechten im Protokoll festhalten. */
export async function audit(tx: Prisma.TransactionClient, a: Access, action: string, subject?: Named) {
  await tx.auditEntry.create({ data: { organizationId: a.orgId, actor: fullName(a.member.user), subject: subject ? fullName(subject) : null, action } });
}
