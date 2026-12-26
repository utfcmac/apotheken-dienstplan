/**
 * Freigabe "Offene Schichten sehen und anfragen" fuer den eigenen Standort.
 *
 * Eigener Standort ist der einzige aktive des Betriebs, bei mehreren der, an
 * dem die Person zuerst eingeteilt wird. Wer schon irgendeinen Eintrag hat,
 * bleibt unveraendert - auch ein entzogener (leere Rechteliste) zaehlt, damit
 * er nicht wieder auflebt.
 */
import type { Prisma } from "@prisma/client";

type Tx = Prisma.TransactionClient;

export async function grantOwnBranch(tx: Tx, organizationId: string, userIds?: string[], bookedAt?: string | null) {
  let branchId = bookedAt;
  if (!branchId) {
    const active = await tx.branch.findMany({ where: { organizationId, isActive: true }, select: { id: true }, take: 2 });
    if (active.length !== 1) return;
    branchId = active[0].id;
  }
  const members = await tx.organizationMember.findMany({ where: { organizationId, role: "EMPLOYEE", deletedAt: null, branchAccess: { none: {} }, ...(userIds ? { userId: { in: userIds } } : {}) }, select: { id: true } });
  if (members.length) await tx.branchAccess.createMany({ data: members.map((m) => ({ organizationId, memberId: m.id, branchId, rights: ["REQUEST_SHIFTS" as const] })), skipDuplicates: true });
}
