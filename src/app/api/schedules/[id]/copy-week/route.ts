import { z } from "zod";
import { api, body, serial, ApiError } from "@/lib/api";
import { addDate, isoWeek, weekDate } from "@/lib/berlin";
import { assertCan, requireAccess } from "@/lib/access";
import { ensureSchedule, plannableBranch } from "@/lib/shift-service";
import { assignableUserIds, assignmentProblems, loadAssignmentData, shiftInclude } from "@/lib/planning";
import { emitToBranch } from "@/lib/emit";

const input = z.object({
  weeks: z.number().int().min(1).max(26),
  every: z.number().int().min(1).max(4).default(1),
  withPeople: z.boolean().default(true),
});

/**
 * Uebernimmt die Woche in kommende Wochen. Wochen, in denen schon Schichten
 * stehen, bleiben unberuehrt; an Feiertagen entstehen keine Schichten.
 * Personen werden nur uebernommen, wenn sie dort verfuegbar sind.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const a = await requireAccess();
    const { id } = await context.params;
    const data = await body(request, input);
    const result = await serial(async (tx) => {
      const source = await tx.schedule.findFirst({ where: { id, organizationId: a.orgId, deletedAt: null }, include: { shifts: { where: { deletedAt: null }, include: { bookings: true } } } });
      if (!source) throw new ApiError("Plan nicht gefunden.", 404);
      assertCan(a, "EDIT_SHIFTS", source.branchId);
      if (!source.branchId) throw new ApiError("Dieser Plan hat keinen Standort.", 409);
      if (!source.shifts.length) throw new ApiError("Diese Woche enthält keine Schichten.", 409);
      const branch = await plannableBranch(tx, a, source.branchId);
      const holidays = new Set((await tx.holiday.findMany({ where: { organizationId: a.orgId } })).map((h) => h.date.toISOString().slice(0, 10)));
      const allowed = assignableUserIds(a), people = [...new Set(source.shifts.flatMap((s) => s.bookings.map((b) => b.userId)))].filter((u) => !allowed || allowed.includes(u));
      const monday = weekDate(source.year, source.weekNumber);
      const created: string[] = [], skipped: string[] = [];
      let left = 0;
      for (let n = 1; n <= data.weeks; n++) {
        const week = isoWeek(addDate(monday, n * data.every * 7)), label = "KW " + week.weekNumber + "/" + week.year;
        const target = await ensureSchedule(tx, a.orgId, branch.id, week, { ...source, isPublic: false });
        if (target.isPublic || await tx.shift.count({ where: { scheduleId: target.id, deletedAt: null } })) { skipped.push(label); continue; }
        created.push(label);
        const fresh = [];
        for (const s of source.shifts) {
          if (holidays.has(weekDate(week.year, week.weekNumber, s.dayOfWeek))) continue;
          const { id: oldId, scheduleId: _s, createdAt: _c, deletedAt: _d, bookings, ...fields } = s;
          void oldId; void _s; void _c; void _d;
          fresh.push({ shift: await tx.shift.create({ data: { ...fields, scheduleId: target.id }, include: shiftInclude }), bookings });
        }
        if (!data.withPeople || !people.length || !fresh.length) continue;
        const known = await loadAssignmentData(tx, a.orgId, fresh.map((f) => f.shift), people);
        for (const { shift, bookings } of fresh) for (const b of bookings) {
          if (!people.includes(b.userId) || assignmentProblems(known, shift, b.userId).length) { left++; continue; }
          await tx.booking.create({ data: { shiftId: shift.id, userId: b.userId, bookedBy: a.userId } });
        }
      }
      return { created, skipped, unassigned: left, branchId: branch.id };
    });
    emitToBranch(a.orgId, result.branchId, "schedule:updated");
    return { created: result.created, skipped: result.skipped, unassigned: result.unassigned };
  });
}
