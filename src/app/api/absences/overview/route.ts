import { z } from "zod";
import { api } from "@/lib/api";
import { db } from "@/lib/db";
import { requireAccess, staffIds } from "@/lib/access";
import { berlinDate } from "@/lib/berlin";
import { absencesOf, contractInclude, contractsOf, holidaySet, vacationDays } from "@/lib/balance";
import { schoolHolidays } from "@/lib/schulferien-laden";

const iso = (d: Date) => d.toISOString().slice(0, 10);
/** Jahresuebersicht: eigene Zeile immer, andere nur mit dem Recht "Abwesenheiten". */
export async function GET(request: Request) {
  return api(async () => {
    const a = await requireAccess();
    const year = z.coerce.number().int().min(2000).max(2100).parse(new URL(request.url).searchParams.get("year") ?? berlinDate().slice(0, 4));
    const first = new Date(year + "-01-01"), last = new Date(year + "-12-31"), within = { dateFrom: { lte: last }, dateTo: { gte: first } };
    const managed = staffIds(a, "MANAGE_ABSENCES");
    const members = await db.organizationMember.findMany({ where: { organizationId: a.orgId, isActive: true, ...(managed ? { userId: { in: [a.userId, ...managed] } } : {}) }, include: { ...contractInclude, vacationYears: { where: { year } }, user: { select: { firstName: true, lastName: true } } }, orderBy: [{ user: { lastName: "asc" } }, { user: { firstName: "asc" } }] });
    const ids = members.map((m) => m.userId);
    const [absences, spans, holidays, blocked, schulferien] = await Promise.all([
      db.absence.findMany({ where: { userId: { in: ids }, status: { in: ["APPROVED", "PENDING"] }, category: { organizationId: a.orgId }, ...within }, select: { id: true, userId: true, dateFrom: true, dateTo: true, status: true, category: { select: { name: true, color: true } } }, orderBy: { dateFrom: "asc" } }),
      absencesOf(a.orgId, ids), holidaySet(a.orgId),
      db.calendarPeriod.findMany({ where: { organizationId: a.orgId, kind: "BLOCKED", ...within }, orderBy: { dateFrom: "asc" } }),
      schoolHolidays(a.orgId, year + "-01-01", year + "-12-31"),
    ]);
    return {
      year,
      holidays: [...holidays].filter((d) => d.startsWith(year + "-")).sort(),
      blocked: blocked.map((p) => ({ id: p.id, name: p.name, from: iso(p.dateFrom), to: iso(p.dateTo) })),
      schulferien,
      people: members.map((m) => {
        const special = m.vacationYears[0], entitled = special?.days ?? m.vacationDays, contracts = contractsOf(m), own = spans.get(m.userId) ?? [];
        const taken = vacationDays(contracts, own, holidays, year, true), requested = vacationDays(contracts, own, holidays, year, false);
        return {
          userId: m.userId, name: m.user.lastName + ", " + m.user.firstName, position: m.position,
          vacation: entitled === null ? null : { total: entitled + (special?.carryOver ?? 0), taken, requested, remaining: entitled + (special?.carryOver ?? 0) - taken },
          absences: absences.filter((x) => x.userId === m.userId).map((x) => ({ id: x.id, from: iso(x.dateFrom), to: iso(x.dateTo), pending: x.status === "PENDING", name: x.category.name, color: x.category.color })),
        };
      }),
    };
  });
}
