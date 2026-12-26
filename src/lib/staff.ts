import { ApiError } from "./errors";
import { db } from "./db";
import { canStaff, requireManageAccount, type Access } from "./access";
import type { StaffRightKey } from "./access-shared";

/**
 * Mitglied derselben Organisation, auf dessen Personaldaten die angemeldete
 * Person mit diesem Recht zugreifen darf (Admins immer, jede Person auf sich
 * selbst nur, wenn allowSelf gesetzt ist). Sonst 404 - ohne Recht bleibt
 * verborgen, ob es die Person gibt.
 */
export async function staffMember(a: Access, memberId: string, right: StaffRightKey, allowSelf = false) {
  const target = await db.organizationMember.findFirst({ where: { id: memberId, organizationId: a.orgId, deletedAt: null } });
  if (!target) throw new ApiError("Nicht gefunden.", 404);
  if (allowSelf && target.userId === a.userId) return target;
  if (!canStaff(a, right, target.userId)) throw new ApiError("Nicht gefunden.", 404);
  return target;
}

export const contactSelect = { id: true, label: true, value: true, note: true } as const;

/** Gehoert die Person auch zu einem anderen Betrieb, sind ihre Kontaktdaten ihre eigene Sache. */
export const inOtherOrgs = (orgId: string, userId: string) => db.organizationMember.count({ where: { userId, organizationId: { not: orgId } } });

/** Kontaktdaten aendert die Person selbst oder die Administration, wenn sie dieses Konto verwalten darf. */
export async function requireContactEdit(a: Access, target: { userId: string; role: string }) {
  if (target.userId === a.userId) return;
  if (!a.isAdmin) throw new ApiError("Kontaktdaten ändern nur die Person selbst oder die Administration.", 403);
  requireManageAccount(a, target);
  if (await inOtherOrgs(a.orgId, target.userId)) throw new ApiError("Diese Person gehört zu mehreren Betrieben und ändert ihre Kontaktdaten selbst.", 403);
}

/** Person, deren weitere Kontaktangaben die angemeldete Person aendern darf. */
export async function contactOwner(a: Access, memberId: string) {
  const target = await staffMember(a, memberId, "VIEW_PROFILE", true);
  await requireContactEdit(a, target);
  return target;
}
