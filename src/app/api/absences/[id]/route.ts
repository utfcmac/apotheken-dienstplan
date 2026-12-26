import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { api, body, serial, ApiError } from "@/lib/api";
import { canStaff, requireAccess, type Access } from "@/lib/access";
import { validDate } from "@/lib/berlin";
import { emitChange } from "@/lib/emit";
import { notify } from "@/lib/planning";
import { affectedShifts, germanSpan, requireSpan } from "@/lib/absence-impact";
import { sprungziel } from "@/lib/sprungziele";

type Context = { params: Promise<{ id: string }> };
const include = {
  user: { select: { id: true, firstName: true, lastName: true, profileImage: true } },
  category: { select: { id: true, name: true, color: true, isPaid: true } },
} as const;

/** Eigene Abwesenheit oder eine, die die angemeldete Person entscheiden darf - sonst 404. */
async function absenceFor(tx: Prisma.TransactionClient, a: Access, id: string) {
  const absence = await tx.absence.findFirst({ where: { id, category: { organizationId: a.orgId } } });
  if (!absence) throw new ApiError("Nicht gefunden.", 404);
  const self = absence.userId === a.userId;
  const manages = canStaff(a, "MANAGE_ABSENCES", absence.userId) && (a.isAdmin || !self);
  if (!self && !manages) throw new ApiError("Nicht gefunden.", 404);
  if (!await tx.organizationMember.findFirst({ where: { organizationId: a.orgId, userId: absence.userId, isActive: true } })) throw new ApiError("Nicht gefunden.", 404);
  return { absence, manages };
}

const updateAbsenceSchema = z.object({
  status: z.enum(["PENDING", "APPROVED", "DECLINED"]).optional(),
  dateFrom: z.string().refine(validDate).optional(),
  dateTo: z.string().refine(validDate).optional(),
  note: z.string().max(2000).nullable().optional(),
  categoryId: z.string().optional(),
  /** Stand, den die Leitung vor sich hat. Genehmigt wird nur genau dieser. */
  updatedAt: z.string().optional(),
});

export async function PATCH(request: Request, context: Context) {
  return api(async () => {
    const a = await requireAccess();
    const { id } = await context.params, data = await body(request, updateAbsenceSchema);
    // Pruefen und Aendern in einem Schritt: Sonst liesse sich ein Antrag noch waehrend der Genehmigung verlaengern.
    const updated = await serial(async (tx) => {
      const { absence, manages } = await absenceFor(tx, a, id);
      if (data.updatedAt && data.updatedAt !== absence.updatedAt.toISOString()) throw new ApiError("Der Antrag wurde inzwischen geändert. Bitte neu laden und noch einmal prüfen.", 409);
      if (data.dateFrom || data.dateTo) requireSpan(data.dateFrom || absence.dateFrom.toISOString().slice(0, 10), data.dateTo || absence.dateTo.toISOString().slice(0, 10));
      if ((data.status === "APPROVED" || data.status === "DECLINED") && !manages) throw new ApiError("Diese Abwesenheit darfst du nicht entscheiden.", 403);
      if (!manages && absence.status !== "PENDING") throw new ApiError("Nur offene Anträge lassen sich ändern.");
      if (data.categoryId && !await tx.absenceCategory.findFirst({ where: { id: data.categoryId, organizationId: a.orgId } })) throw new ApiError("Kategorie nicht gefunden.", 404);
      const result = await tx.absence.update({
        where: { id: absence.id },
        data: {
          ...(data.status !== undefined && { status: data.status }),
          ...(data.dateFrom !== undefined && { dateFrom: new Date(data.dateFrom + "T00:00:00.000Z") }),
          ...(data.dateTo !== undefined && { dateTo: new Date(data.dateTo + "T00:00:00.000Z") }),
          ...(data.note !== undefined && { note: data.note }),
          ...(data.categoryId !== undefined && { categoryId: data.categoryId }),
        },
        include,
      });
      if (data.status && data.status !== absence.status) await notify(tx, a.orgId, a.userId, [absence.userId], "Abwesenheitsantrag " + (data.status === "APPROVED" ? "genehmigt" : data.status === "DECLINED" ? "abgelehnt" : "zur Prüfung"), germanSpan(result.dateFrom.toISOString(), result.dateTo.toISOString()), undefined, { link: sprungziel.abwesenheit(result) });
      // Verschiebt die Leitung den Zeitraum, erfaehrt es die Person. An sich selbst schickt notify nichts.
      else if (+result.dateFrom !== +absence.dateFrom || +result.dateTo !== +absence.dateTo) await notify(tx, a.orgId, a.userId, [absence.userId], "Abwesenheit geändert", "Neuer Zeitraum: " + germanSpan(result.dateFrom.toISOString(), result.dateTo.toISOString()), undefined, { link: sprungziel.abwesenheit(result) });
      return result;
    });
    emitChange(a.orgId, [updated.userId]);
    return { absence: updated, affectedShifts: updated.status === "APPROVED" && (data.status || data.dateFrom || data.dateTo) ? await affectedShifts(a, updated.userId, updated.dateFrom.toISOString().slice(0, 10), updated.dateTo.toISOString().slice(0, 10)) : 0 };
  });
}

export async function DELETE(_request: Request, context: Context) {
  return api(async () => {
    const a = await requireAccess();
    const { id } = await context.params;
    const userId = await serial(async (tx) => {
      const { absence, manages } = await absenceFor(tx, a, id);
      if (!manages && absence.status !== "PENDING") throw new ApiError("Nur offene Anträge lassen sich löschen.");
      await tx.absence.delete({ where: { id: absence.id } });
      if (absence.status !== "DECLINED") await notify(tx, a.orgId, a.userId, [absence.userId], absence.status === "PENDING" ? "Abwesenheitsantrag gelöscht" : "Abwesenheit gelöscht", germanSpan(absence.dateFrom.toISOString(), absence.dateTo.toISOString()), undefined, { link: "/employees/absences" });
      return absence.userId;
    });
    emitChange(a.orgId, [userId]);
    return { success: true };
  });
}
