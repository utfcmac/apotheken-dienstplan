import { z } from "zod";
import { api, body, serial, ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { addDate, isoWeek, shiftRange, weekDays } from "@/lib/berlin";
import { assertCan, requireAccess } from "@/lib/access";
import { absencesOf, contractAt, contractInclude, contractsOf, dailyTarget, holidaySet } from "@/lib/balance";
import { solvePlan } from "@/lib/auto-plan";
import { assignableUserIds, assignmentProblems, ineffectiveBookings, loadAssignmentData, shiftInclude, withoutHours } from "@/lib/planning";
import { branchNeeds, shiftsAround, toCheckShift } from "@/lib/plan-checks";
import { closeIfFull, fillPlace, nowMinutes } from "@/lib/replacement";
import { emitToBranch } from "@/lib/emit";

type Context = { params: Promise<{ id: string }> };

async function planFor(id: string) {
  const a = await requireAccess();
  const plan = await db.schedule.findFirst({ where: { id, organizationId: a.orgId, deletedAt: null } });
  if (!plan) throw new ApiError("Plan nicht gefunden.", 404);
  assertCan(a, "EDIT_SHIFTS", plan.branchId);
  return { a, plan };
}

/** Berechnet einen Vorschlag. Gespeichert wird erst mit PUT. */
export async function POST(request: Request, context: Context) {
  return api(async () => {
    const { a, plan } = await planFor((await context.params).id);
    const { overtimeHours } = await body(request, z.object({ overtimeHours: z.number().min(0).max(20).default(0) }));
    const dates = weekDays(plan.year, plan.weekNumber), allowed = assignableUserIds(a);
    const [shifts, members] = await Promise.all([
      db.shift.findMany({ where: { scheduleId: plan.id, deletedAt: null }, include: shiftInclude }),
      db.organizationMember.findMany({ where: { organizationId: a.orgId, isActive: true, ...(allowed ? { userId: { in: allowed } } : {}) }, include: { ...contractInclude, user: { select: { firstName: true, lastName: true } } } }),
    ]);
    // Wer ausfaellt, macht seinen Platz frei - nicht aber in Schichten, die schon vorbei sind.
    const now = nowMinutes(), gone = await ineffectiveBookings(db, a.orgId, shifts.filter((s) => shiftRange(s).end > now));
    const absent = (s: (typeof shifts)[number]) => s.bookings.filter((b) => gone.has(b.id));
    const free = (s: (typeof shifts)[number]) => Math.max(0, s.maxEmployees - s.bookings.length + absent(s).length);
    const slots = shifts.reduce((sum, s) => sum + free(s), 0);
    if (!slots) return { proposals: [], openSlots: 0 };
    const ids = members.map((m) => m.userId), saturdays = Array.from({ length: 8 }, (_, i) => isoWeek(addDate(dates[0], -7 * (i + 1))));
    const [known, around, need, holidays, absences, recent] = await Promise.all([
      loadAssignmentData(db, a.orgId, shifts, ids),
      shiftsAround(db, plan, ids),
      branchNeeds(db, plan),
      holidaySet(a.orgId),
      absencesOf(a.orgId, ids),
      db.booking.findMany({ where: { userId: { in: ids }, shift: { deletedAt: null, dayOfWeek: 6, schedule: { organizationId: a.orgId, deletedAt: null, OR: saturdays.map((w) => ({ year: w.year, weekNumber: w.weekNumber })) } } }, select: { userId: true } }),
    ]);
    const byId = new Map(shifts.map((s) => [s.id, s])), goneAround = withoutHours(await ineffectiveBookings(db, a.orgId, around));
    const proposals = await solvePlan({
      open: shifts.map((s) => ({ ...toCheckShift(s, gone), free: free(s) })),
      existing: around.map((s) => toCheckShift(s, goneAround)),
      needs: need,
      weekDates: dates,
      overtimeMinutes: overtimeHours * 60,
      possible: (shiftId, userId) => !assignmentProblems(known, byId.get(shiftId)!, userId).length,
      people: members.map((m) => {
        const contracts = contractsOf(m), current = contractAt(contracts, dates[0]);
        return {
          userId: m.userId, qualifications: m.qualifications, workDays: current.workDays, weeklyMinutes: current.hoursPerWeek * 60,
          targetMinutes: Math.round(dates.reduce((sum, d) => sum + dailyTarget(contracts, absences.get(m.userId) ?? [], holidays, d), 0)),
          recentSaturdays: recent.filter((r) => r.userId === m.userId).length,
        };
      }),
    });
    // Zuerst fuellen sich die leeren Plaetze, dann die Plaetze der Ausfallenden.
    const places = new Map(shifts.map((s) => [s.id, [...Array<null>(Math.max(0, s.maxEmployees - s.bookings.length)).fill(null), ...absent(s).map((b) => b.user.firstName + " " + b.user.lastName)]]));
    const names = new Map(members.map((m) => [m.userId, m.user.firstName + " " + m.user.lastName]));
    return {
      openSlots: slots,
      proposals: proposals
        .map((p) => { const s = byId.get(p.shiftId)!; return { ...p, name: names.get(p.userId)!, date: shiftRange(s).date, shiftFrom: s.shiftFrom, shiftTo: s.shiftTo, title: s.title }; })
        .sort((x, y) => x.date.localeCompare(y.date) || x.shiftFrom.localeCompare(y.shiftFrom) || x.name.localeCompare(y.name, "de"))
        .map((p) => ({ ...p, insteadOf: places.get(p.shiftId)!.shift() ?? null })),
    };
  });
}

/** Uebernimmt ausgewaehlte Vorschlaege. Jede Einteilung wird erneut geprueft. */
export async function PUT(request: Request, context: Context) {
  return api(async () => {
    const { a, plan } = await planFor((await context.params).id);
    const { assignments } = await body(request, z.object({ assignments: z.array(z.object({ shiftId: z.string(), userId: z.string() })).min(1).max(500) }));
    const allowed = assignableUserIds(a);
    const result = await serial(async (tx) => {
      const own = new Set((await tx.shift.findMany({ where: { scheduleId: plan.id, deletedAt: null }, select: { id: true } })).map((s) => s.id));
      let done = 0;
      const failed: string[] = [];
      for (const x of assignments) {
        if (!own.has(x.shiftId)) throw new ApiError("Schicht gehört nicht zu diesem Plan.", 400);
        if (allowed && !allowed.includes(x.userId)) throw new ApiError("Diese Person ist dir nicht zum Einplanen zugeordnet.", 403);
        try { await fillPlace(tx, a, x.shiftId, x.userId); done++; } catch (error) { if (!(error instanceof ApiError)) throw error; failed.push(error.message); }
      }
      const closed: string[] = [];
      for (const id of new Set(assignments.map((x) => x.shiftId))) closed.push(...await closeIfFull(tx, a, id));
      return { done, failed, closed };
    });
    emitToBranch(a.orgId, plan.branchId, "booking:changed", [...assignments.map((x) => x.userId), ...result.closed]);
    return { assigned: result.done, failed: [...new Set(result.failed)] };
  });
}
