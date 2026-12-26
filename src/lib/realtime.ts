/**
 * Welche Echtzeit-Raeume eine Verbindung betreten darf - berechnet aus den
 * aktuellen Rechten in der Datenbank. Wird vom Server (server.ts) bei der
 * Verbindung, bei jedem Client-Ereignis, nach Rechteaenderungen und in
 * regelmaessigen Abstaenden aufgerufen.
 */
import { db } from "./db";
import { isAdminRole, normalizeBranchRights } from "./access-shared";
import { rooms } from "./emit";
import { isLoginValid } from "./access-end";

export type RealtimeSession = { userId: string; orgId: string; sessionVersion: number; loginId: string | undefined };

/** Erlaubte feste Raeume; null bedeutet: kein Zugriff mehr (Verbindung trennen). */
export async function allowedRooms(session: RealtimeSession): Promise<Set<string> | null> {
  if (!await isLoginValid(session.loginId)) return null;
  const member = await db.organizationMember.findFirst({
    where: { userId: session.userId, organizationId: session.orgId, user: { sessionVersion: session.sessionVersion }, isActive: true, isActivated: true, organization: { deletedAt: null } },
    select: { id: true, role: true },
  });
  if (!member) return null;
  const allowed = new Set([rooms.user(session.userId)]);
  if (isAdminRole(member.role)) {
    allowed.add(rooms.admins(session.orgId));
    return allowed;
  }
  if (member.role === "MANAGER") allowed.add(rooms.managers(session.orgId));
  const grants = await db.branchAccess.findMany({ where: { memberId: member.id, organizationId: session.orgId }, select: { branchId: true, rights: true } });
  for (const g of grants) if (normalizeBranchRights(g.rights, member.role).length) allowed.add(rooms.branch(g.branchId));
  return allowed;
}
