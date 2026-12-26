/** Was eine Abwesenheit fuer die Besetzung bedeutet - Grundlage fuer die Entscheidung. */
import { db } from "./db";
import { addDate, berlinDate, isoWeek, shiftRange, weekdayOf } from "./berlin";
import { canStaff, type Access } from "./access";
import { absencesOf, contractInclude, contractsOf, holidaySet, overlapNote, plainTarget, vacationDays } from "./balance";
import { ApiError } from "./api";
import { satisfies, type OpeningHours, type StaffingRuleInput } from "./checks";
import { lastShiftDate } from "./planning";

const iso = (d: Date) => d.toISOString().slice(0, 10);
export const germanDate = (d: string) => new Date(d.slice(0, 10) + "T12:00:00Z").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
export const germanSpan = (from: string, to: string) => (from.slice(0, 10) === to.slice(0, 10) ? germanDate(from) : germanDate(from) + " bis " + germanDate(to));

/** Auch Elternzeit passt in drei Jahre; laengere Spannen sind Tippfehler. */
export function requireSpan(from: string, to: string) {
  if (from > to) throw new ApiError("Enddatum liegt vor dem Beginn.");
  if (to > addDate(from, 1100)) throw new ApiError("Eine Abwesenheit kann höchstens drei Jahre dauern.");
}

async function bookedShifts(orgId: string, userId: string, from: string, to: string) {
  const weeks = new Map<string, { year: number; weekNumber: number }>();
  for (let d = addDate(from, -1); d <= to; d = addDate(d, 1)) { const w = isoWeek(d); weeks.set(w.year + "-" + w.weekNumber, w); }
  const shifts = await db.shift.findMany({ where: { deletedAt: null, bookings: { some: { userId } }, schedule: { organizationId: orgId, deletedAt: null, OR: [...weeks.values()].map((w) => ({ year: w.year, weekNumber: w.weekNumber })) } }, include: { schedule: { include: { branch: { select: { name: true } } } } } });
  return shifts.filter((s) => shiftRange(s).date <= to && lastShiftDate(s) >= from);
}
/** Kommende Schichten, die durch die Abwesenheit unbesetzt werden. */
export async function affectedShifts(a: Access, userId: string, from: string, to: string): Promise<number> {
  const today = berlinDate();
  return to < today ? 0 : (await bookedShifts(a.orgId, userId, from < today ? today : from, to)).length;
}

export type Staffer = { userId: string; qualifications: string[]; works: (date: string) => boolean };
export type Shortage = { label: string; need: number; left: number; from: string; to: string; days: number };
/**
 * Tage, an denen mit dieser Abwesenheit weniger Personen einer Qualifikation
 * da sind, als die Mindestbesetzungen aller Standorte zusammen verlangen -
 * oder genau so viele (dann darf niemand mehr ausfallen).
 */
export function shortages(dates: string[], absentUser: string, staff: Staffer[], away: (userId: string, date: string) => boolean, branches: { opening: OpeningHours; rules: StaffingRuleInput[] }[], holidays: Set<string>): Shortage[] {
  const perDay: (Omit<Shortage, "from" | "to" | "days"> & { date: string })[] = [];
  const person = staff.find((s) => s.userId === absentUser);
  if (!person) return [];
  for (const date of dates) {
    if (holidays.has(date) || !person.works(date)) continue;
    const day = weekdayOf(date), need = new Map<string, number>();
    for (const b of branches) {
      if (!b.opening[String(day)]?.length) continue;
      // Regeln fuer Teilzeiten derselben Qualifikation nicht addieren.
      const own = new Map<string, number>();
      for (const r of b.rules) if (r.days.includes(day)) { const q = r.qualification ?? ""; own.set(q, Math.max(own.get(q) ?? 0, r.minCount)); }
      for (const [q, n] of own) need.set(q, (need.get(q) ?? 0) + n);
    }
    for (const [q, n] of need) {
      if (!satisfies(q || null, person.qualifications)) continue;
      const left = staff.filter((s) => s.userId !== absentUser && s.works(date) && !away(s.userId, date) && satisfies(q || null, s.qualifications)).length;
      if (left <= n) perDay.push({ label: q || "Personen", need: n, left, date });
    }
  }
  const result: Shortage[] = [];
  for (const d of perDay) {
    const last = result.find((r) => r.label === d.label && r.need === d.need && r.left === d.left && dates.indexOf(d.date) - dates.indexOf(r.to) <= 3);
    if (last) { last.to = d.date; last.days++; } else result.push({ label: d.label, need: d.need, left: d.left, from: d.date, to: d.date, days: 1 });
  }
  return result.sort((x, y) => Number(x.left >= x.need) - Number(y.left >= y.need) || x.from.localeCompare(y.from));
}

/**
 * Auswirkung eines Zeitraums. Die Person selbst erfaehrt nur Urlaubssperren
 * und den eigenen Resturlaub; Angaben zur Besetzung und zu anderen gibt es
 * nur mit dem Recht, ueber ihre Abwesenheiten zu entscheiden.
 */
export async function absenceImpact(a: Access, userId: string, from: string, to: string, categoryId?: string, excludeId?: string) {
  const decides = canStaff(a, "MANAGE_ABSENCES", userId) && (a.isAdmin || userId !== a.userId);
  const dates: string[] = [];
  for (let d = from; d <= to; d = addDate(d, 1)) dates.push(d);
  const [members, holidays, periods, category] = await Promise.all([
    db.organizationMember.findMany({ where: { organizationId: a.orgId, isActive: true, ...(decides ? {} : { userId }) }, include: { ...contractInclude, vacationYears: true, user: { select: { firstName: true, lastName: true } } } }),
    holidaySet(a.orgId),
    db.calendarPeriod.findMany({ where: { organizationId: a.orgId, kind: "BLOCKED", dateFrom: { lte: new Date(to) }, dateTo: { gte: new Date(from) } } }),
    categoryId ? db.absenceCategory.findFirst({ where: { id: categoryId, organizationId: a.orgId } }) : null,
  ]);
  const own = members.find((m) => m.userId === userId)!, contracts = contractsOf(own);
  const rows = await db.absence.findMany({
    where: { userId: { in: members.map((m) => m.userId) }, status: { in: ["APPROVED", "PENDING"] }, category: { organizationId: a.orgId }, dateFrom: { lte: new Date(to) }, dateTo: { gte: new Date(from) }, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { userId: true, dateFrom: true, dateTo: true, status: true, category: { select: { name: true, isVacation: true, usesBalance: true } } },
    orderBy: { dateFrom: "asc" },
  });
  const blocked = periods.map((p) => ({ name: p.name, from: iso(p.dateFrom), to: iso(p.dateTo) }));

  // Eigene Eintraege derselben Person, nur die gemeinsamen Tage.
  const overlaps = rows.filter((r) => r.userId === userId).map((r) => ({
    name: r.category.name, from: iso(r.dateFrom) < from ? from : iso(r.dateFrom), to: iso(r.dateTo) > to ? to : iso(r.dateTo), pending: r.status === "PENDING",
    note: category && overlapNote(category, { ...r.category, approved: r.status === "APPROVED" }),
  }));

  let vacation = null;
  if (!category || category.isVacation) {
    const others = (await absencesOf(a.orgId, [userId], excludeId)).get(userId) ?? [];
    vacation = [...new Set([from, to].map((d) => Number(d.slice(0, 4))))].flatMap((year) => {
      const special = own.vacationYears.find((v) => v.year === year), entitled = special?.days ?? own.vacationDays;
      if (entitled === null) return [];
      const total = entitled + (special?.carryOver ?? 0), taken = vacationDays(contracts, others, holidays, year, true);
      const after = vacationDays(contracts, [...others, { from, to, usesBalance: false, isVacation: true, approved: true }], holidays, year, true);
      return [{ year, days: after - taken, before: total - taken, after: total - after }];
    });
  }
  if (!decides) return { decides, blocked, overlaps, vacation, shortages: [], others: [], shifts: [] };

  const [branches, shifts] = await Promise.all([
    db.branch.findMany({ where: { organizationId: a.orgId, isActive: true }, select: { openingHours: true, staffingRules: true } }),
    bookedShifts(a.orgId, userId, from, to),
  ]);
  const terms = new Map(members.map((m) => [m.userId, contractsOf(m)]));
  const approved = rows.filter((r) => r.status === "APPROVED" && r.userId !== userId);
  const names = new Map(members.map((m) => [m.userId, m.user.firstName + " " + m.user.lastName]));
  return {
    decides, blocked, overlaps, vacation,
    shortages: shortages(dates, userId, members.map((m) => ({ userId: m.userId, qualifications: m.qualifications, works: (d) => plainTarget(terms.get(m.userId)!, d) > 0 })), (u, d) => approved.some((r) => r.userId === u && iso(r.dateFrom) <= d && iso(r.dateTo) >= d), branches.map((b) => ({ opening: b.openingHours as OpeningHours, rules: b.staffingRules })), holidays),
    // Namen nur von Personen, deren Abwesenheiten man ohnehin sehen darf.
    others: rows.filter((r) => r.userId !== userId && canStaff(a, "MANAGE_ABSENCES", r.userId)).map((r) => ({ name: names.get(r.userId)!, from: iso(r.dateFrom), to: iso(r.dateTo), pending: r.status === "PENDING" })),
    shifts: shifts.map((s) => ({ id: s.id, date: shiftRange(s).date, shiftFrom: s.shiftFrom, shiftTo: s.shiftTo, branch: s.schedule.branch?.name ?? null, isPublic: s.schedule.isPublic })).sort((x, y) => x.date.localeCompare(y.date)),
  };
}
