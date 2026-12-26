import { api } from "@/lib/api";
import { db } from "@/lib/db";
import { requireAccess } from "@/lib/access";
import { creditedMinutes, pauseMinutes, recordMinutes, shiftRange } from "@/lib/berlin";
import { csvFile, csvHours } from "@/lib/csv";
import { workedShifts } from "@/lib/erase";

/** GET /api/employees/[id]/work-times - Arbeitszeiten eines deaktivierten Kontos als CSV, zum Aufbewahren vor dem Loeschen. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const a = await requireAccess(), { id } = await context.params;
    const shifts = await workedShifts(db, a, id);
    const { user } = await db.organizationMember.findUniqueOrThrow({ where: { id }, select: { user: { select: { id: true, firstName: true, lastName: true } } } });
    const [records, branches] = await Promise.all([
      db.timeRecord.findMany({ where: { organizationId: a.orgId, userId: user.id }, include: { category: { select: { name: true } } } }),
      db.branch.findMany({ where: { organizationId: a.orgId }, select: { id: true, name: true } }),
    ]);
    const branch = new Map(branches.map((b) => [b.id, b.name])), place = (branchId: string | null) => branch.get(branchId ?? "") ?? "";
    const rows = [
      ...records.map((r) => ({ kind: "Erfasst", date: r.date.toISOString().slice(0, 10), from: r.timeFrom ?? "", to: r.timeTo ?? "", pause: Math.round(r.breakSeconds / 60), minutes: recordMinutes(r), place: place(r.branchId), title: r.category?.name ?? "", comment: r.comment ?? "" })),
      ...shifts.map(({ shift: s }) => ({ kind: "Dienstplan", date: shiftRange(s).date, from: s.shiftFrom, to: s.shiftTo, pause: pauseMinutes(s), minutes: creditedMinutes(s), place: place(s.schedule.branchId), title: s.title ?? "", comment: "" })),
    ].sort((x, y) => x.kind.localeCompare(y.kind) || x.date.localeCompare(y.date) || x.from.localeCompare(y.from));
    return csvFile(`Arbeitszeiten ${user.lastName} ${user.firstName}.csv`, [
      ["Nachname", "Vorname", "Quelle", "Datum", "Beginn", "Ende", "Pause (Minuten)", "Stunden", "Standort", "Bezeichnung", "Kommentar"],
      ...rows.map((r) => [user.lastName, user.firstName, r.kind, r.date.split("-").reverse().join("."), r.from, r.to, r.pause, csvHours(r.minutes), r.place, r.title, r.comment]),
    ]);
  });
}
