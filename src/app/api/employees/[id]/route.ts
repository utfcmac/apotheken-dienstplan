import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { api, body, ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { canManageAccount, canStaff, requireAccess, requireAdmin, requireManageAccount } from "@/lib/access";
import { endAllAccess } from "@/lib/access-end";
import { audit } from "@/lib/audit";
import { confirmPassword } from "@/lib/login";
import { notify } from "@/lib/planning";
import { staffMember } from "@/lib/staff";
import { emitChange, refreshRealtime } from "@/lib/emit";

type Context = { params: Promise<{ id: string }> };

/** Gehoert die Person auch zu einem anderen Betrieb, sind ihre Kontaktdaten ihre eigene Sache. */
const elsewhere = (orgId: string, userId: string) => db.organizationMember.count({ where: { userId, organizationId: { not: orgId } } });

/** Mit der Mitgliedschaft enden alle Zugaenge, ausser jemand arbeitet noch in einem anderen Betrieb auf diesem Server. */
async function deactivate(tx: Prisma.TransactionClient, id: string, userId: string) {
  await tx.organizationMember.update({ where: { id }, data: { isActive: false, activationToken: null, activationExpiresAt: null } });
  if (!await tx.organizationMember.count({ where: { userId, isActive: true } })) await endAllAccess(tx, userId);
}

// GET /api/employees/[id] - Personalprofil: Admins, die Person selbst oder "Personalprofil ansehen"
export async function GET(_request: Request, context: Context) {
  return api(async () => {
    const a = await requireAccess();
    const target = await staffMember(a, (await context.params).id, "VIEW_PROFILE", true);
    const employee = await db.organizationMember.findUniqueOrThrow({
      where: { id: target.id },
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, nickname: true, profileImage: true, createdAt: true } } },
    });
    const self = employee.userId === a.userId, shared = !self && !!await elsewhere(a.orgId, employee.userId);
    // Vor der Zusage an diesen Betrieb bleibt die Telefonnummer aus dem anderen Betrieb verborgen.
    if (shared && !employee.isActivated) employee.user.phone = null;
    // "Personalprofil ansehen": Kontakt, Taetigkeit, Qualifikationen. Vertragsdaten
    // (Beschaeftigungsart, Sollstunden) nur mit "Stammdaten bearbeiten".
    const contract = a.isAdmin || self || canStaff(a, "EDIT_PROFILE", employee.userId);
    return {
      id: employee.id, userId: employee.userId, role: employee.role, isActive: employee.isActive, isActivated: employee.isActivated, joinedAt: employee.joinedAt,
      position: employee.position, qualifications: employee.qualifications,
      employmentType: contract ? employee.employmentType : null,
      targetHoursPerWeek: contract ? employee.targetHoursPerWeek : null,
      user: employee.user,
      permissions: {
        self,
        editContact: self || (canManageAccount(a, employee) && !shared),
        editPersonnel: canStaff(a, "EDIT_PROFILE", employee.userId),
        notes: canStaff(a, "EDIT_PROFILE", employee.userId),
        admin: !self && canManageAccount(a, employee),
        invite: !self && a.isAdmin && employee.role !== "OWNER" && (!employee.isActivated || (canManageAccount(a, employee) && !shared)),
        manageAccess: a.isAdmin && (employee.role === "MANAGER" || employee.role === "EMPLOYEE"),
      },
    };
  });
}

const updateEmployeeSchema = z.strictObject({
  position: z.string().max(100).optional(),
  employmentType: z.string().max(100).optional(),
  qualifications: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
  isActive: z.boolean().optional(),
  firstName: z.string().trim().min(1).max(100).optional(),
  lastName: z.string().trim().min(1).max(100).optional(),
  email: z.string().max(254).email().optional(),
  phone: z.string().max(50).optional(),
  nickname: z.string().max(100).optional(),
  /** Aktuelles Passwort, noetig fuer eine neue eigene E-Mail-Adresse. */
  password: z.string().max(128).optional(),
});

// PATCH /api/employees/[id] - Kontaktdaten: Admin oder selbst; Stammdaten: Admin oder "Stammdaten bearbeiten"; Status: Admin
export async function PATCH(request: Request, context: Context) {
  return api(async () => {
    const a = await requireAccess();
    const { id } = await context.params;
    const data = await body(request, updateEmployeeSchema);
    const target = await db.organizationMember.findFirst({ where: { id, organizationId: a.orgId }, include: { user: { select: { firstName: true, lastName: true, email: true } } } });
    const self = target?.userId === a.userId;
    if (!target || (!a.isAdmin && !self && !canStaff(a, "VIEW_PROFILE", target.userId))) throw new ApiError("Nicht gefunden.", 404);
    const { position, employmentType, qualifications, isActive } = data;
    const personnel = [position, employmentType, qualifications].some((v) => v !== undefined);
    const contact = [data.firstName, data.lastName, data.email, data.phone, data.nickname].some((v) => v !== undefined);
    if (personnel && !canStaff(a, "EDIT_PROFILE", target.userId)) throw new ApiError("Stammdaten darf nur ändern, wer dafür freigegeben ist.", 403);
    if (contact && !a.isAdmin && !self) throw new ApiError("Kontaktdaten ändern nur die Person selbst oder die Administration.", 403);
    if ((contact || isActive !== undefined) && a.isAdmin && !self) requireManageAccount(a, target);
    if (contact && !self && await elsewhere(a.orgId, target.userId)) throw new ApiError("Diese Person gehört zu mehreren Betrieben und ändert ihre Kontaktdaten selbst.", 403);
    if (isActive !== undefined) {
      if (!a.isAdmin) throw new ApiError("Nur die Administration aktiviert oder deaktiviert Konten.", 403);
      if (isActive === false && (self || target.role === "OWNER")) throw new ApiError("Eigenes Konto und Inhaber können nicht deaktiviert werden.", 400);
    }
    const email = data.email?.toLowerCase(), newEmail = email !== undefined && email !== target.user.email;
    if (newEmail && self) {
      if (!data.password) throw new ApiError("Bitte bestätige die neue E-Mail-Adresse mit deinem aktuellen Passwort.", 403);
      await confirmPassword(a.member.user, data.password);
    }
    if (newEmail && await db.user.findFirst({ where: { email, NOT: { id: target.userId } } })) throw new ApiError("Diese E-Mail-Adresse wird bereits verwendet.", 409);
    const updated = await db.$transaction(async (tx) => {
      if (personnel) await tx.organizationMember.update({ where: { id }, data: { position, employmentType, qualifications } });
      if (isActive === false) await deactivate(tx, id, target.userId);
      else if (isActive) await tx.organizationMember.update({ where: { id }, data: { isActive } });
      if (isActive !== undefined && isActive !== target.isActive) await audit(tx, a, isActive ? "Konto reaktiviert" : "Konto deaktiviert", target.user);
      if (newEmail) {
        await audit(tx, a, "Anmeldeadresse geändert", target.user);
        await notify(tx, a.orgId, a.userId, [target.userId], "Deine Anmeldeadresse wurde geändert", "Melde dich ab jetzt mit der neuen E-Mail-Adresse an.");
      }
      return tx.user.update({
        where: { id: target.userId },
        data: {
          ...(data.firstName !== undefined && { firstName: data.firstName }),
          ...(data.lastName !== undefined && { lastName: data.lastName }),
          ...(email !== undefined && { email }),
          ...(data.phone !== undefined && { phone: data.phone || null }),
          ...(data.nickname !== undefined && { nickname: data.nickname || null }),
        },
        select: { id: true, firstName: true, lastName: true, email: true, phone: true, nickname: true, profileImage: true },
      });
    });
    if (isActive === false) await refreshRealtime([target.userId]);
    emitChange(a.orgId, [target.userId]);
    return updated;
  });
}

// DELETE /api/employees/[id] - deaktivieren (nur Admins)
export async function DELETE(_request: Request, context: Context) {
  return api(async () => {
    const a = await requireAccess();
    requireAdmin(a);
    const { id } = await context.params;
    const target = await db.organizationMember.findFirst({ where: { id, organizationId: a.orgId }, include: { user: { select: { firstName: true, lastName: true } } } });
    if (!target) throw new ApiError("Nicht gefunden.", 404);
    if (target.userId === a.userId || target.role === "OWNER") throw new ApiError("Eigenes Konto und Inhaber können nicht deaktiviert werden.");
    requireManageAccount(a, target);
    await db.$transaction(async (tx) => {
      await deactivate(tx, id, target.userId);
      if (target.isActive) await audit(tx, a, "Konto deaktiviert", target.user);
    });
    await refreshRealtime([target.userId]);
    emitChange(a.orgId);
    return { success: true };
  });
}
