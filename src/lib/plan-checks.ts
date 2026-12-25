/** Laedt einen Wochenplan und wendet die Pruefregeln aus checks.ts an. */
import type { Prisma } from "@prisma/client";
import { addDate, isoWeek, shiftRange, weekDate } from "./berlin";
import { canStaff, type Access } from "./access";
import { contractAt, contractInclude, contractsOf } from "./balance";
import { coverageIssues, needs, personIssues, type CheckShift, type OpeningHours, type PlanIssue } from "./checks";
import { ineffectiveBookings, shiftInclude, withoutHours, type ShiftWithRelations } from "./planning";

type Tx = Prisma.TransactionClient;
type WeekPlan = { organizationId: string; branchId: string | null; year: number; weekNumber: number };

export const weekDays = (year: number, week: number) => [1, 2, 3, 4, 5, 6, 7].map((d) => weekDate(year, week, d));

export function toCheckShift(s: ShiftWithRelations, ineffective: Pick<ReadonlySet<string>, "has"> = new Set()): CheckShift {
  return { id: s.id, ...shiftRange(s), kind: s.kind, shiftFrom: s.shiftFrom, shiftTo: s.shiftTo, pauseOption: s.pauseOption, pauseValue: s.pauseValue, creditMinutes: s.creditMinutes, userIds: s.bookings.filter((b) => !ineffective.has(b.id)).map((b) => b.userId) };
}

/** Oeffnungszeiten, Feiertage und Bedarf eines Standorts an diesen Tagen (aufsteigend). */
export async function branchDemand(tx: Tx, organizationId: string, branchId: string, dates: string[]) {
  const [branch, rules, holidays] = await Promise.all([
    tx.branch.findUniqueOrThrow({ where: { id: branchId }, select: { openingHours: true } }),
    tx.staffingRule.findMany({ where: { branchId, organizationId } }),
    tx.holiday.findMany({ where: { organizationId, date: { gte: new Date(dates[0]), lte: new Date(dates[dates.length - 1]) } }, select: { date: true } }),
  ]);
  const opening = branch.openingHours as OpeningHours, closed = new Set(holidays.map((h) => h.date.toISOString().slice(0, 10)));
  return { opening, holidays: closed, rules: rules.length, needs: needs(dates, opening, rules, closed) };
}

export async function branchNeeds(tx: Tx, plan: WeekPlan) {
  return plan.branchId ? (await branchDemand(tx, plan.organizationId, plan.branchId, weekDays(plan.year, plan.weekNumber))).needs : [];
}

/** Schichten der Woche und ihrer Nachbarwochen, an denen diese Personen beteiligt sind - ueber alle Standorte. */
export async function shiftsAround(tx: Tx, plan: WeekPlan, userIds: string[]): Promise<ShiftWithRelations[]> {
  const monday = weekDate(plan.year, plan.weekNumber);
  const weeks = [-7, 0, 7].map((n) => isoWeek(addDate(monday, n)));
  return tx.shift.findMany({
    where: { deletedAt: null, bookings: { some: { userId: { in: userIds } } }, schedule: { organizationId: plan.organizationId, deletedAt: null, OR: weeks.map((w) => ({ year: w.year, weekNumber: w.weekNumber })) } },
    include: shiftInclude,
  });
}

/**
 * Hinweise zum Wochenplan. Mit onlyUser nur die Hinweise zu dieser Person.
 * Vertragszeiten sind Stammdaten: Der Hinweis dazu erscheint nur, wer sie sehen darf.
 */
export async function planIssues(tx: Tx, a: Access, plan: WeekPlan & { id: string }, onlyUser?: string): Promise<PlanIssue[]> {
  const dates = weekDays(plan.year, plan.weekNumber);
  const sunday = isoWeek(addDate(dates[0], -1));
  // Ein Notdienst vom Sonntag der Vorwoche reicht bis in den Montag.
  const local = await tx.shift.findMany({
    where: { deletedAt: null, schedule: { organizationId: plan.organizationId, deletedAt: null, branchId: plan.branchId, OR: [{ id: plan.id }, { year: sunday.year, weekNumber: sunday.weekNumber }] } },
    include: shiftInclude,
  });
  const userIds = onlyUser ? [onlyUser] : [...new Set(local.filter((s) => s.scheduleId === plan.id).flatMap((s) => s.bookings.map((b) => b.userId)))];
  const [members, around, need, ineffectiveLocal] = await Promise.all([
    tx.organizationMember.findMany({ where: { organizationId: plan.organizationId, userId: { in: [...new Set([...userIds, ...local.flatMap((s) => s.bookings.map((b) => b.userId))])] } }, include: { ...contractInclude, user: { select: { firstName: true, lastName: true } } } }),
    userIds.length ? shiftsAround(tx, plan, userIds) : Promise.resolve([]),
    onlyUser ? Promise.resolve([]) : branchNeeds(tx, plan),
    ineffectiveBookings(tx, plan.organizationId, local),
  ]);
  const ineffective = withoutHours(await ineffectiveBookings(tx, plan.organizationId, around));
  const checked = around.map((s) => toCheckShift(s, ineffective));
  const issues = coverageIssues(need, local.map((s) => toCheckShift(s, ineffectiveLocal)), new Map(members.map((m) => [m.userId, m.qualifications])));
  for (const m of members) {
    if (!userIds.includes(m.userId)) continue;
    const contract = a.isAdmin || canStaff(a, "EDIT_PROFILE", m.userId);
    issues.push(...personIssues({ userId: m.userId, name: m.user.firstName + " " + m.user.lastName, weeklyMinutes: contract ? contractAt(contractsOf(m), dates[0]).hoursPerWeek * 60 : null }, checked, dates));
  }
  const order = { error: 0, warn: 1, info: 2 };
  return issues.sort((x, y) => order[x.level] - order[y.level] || x.date.localeCompare(y.date) || x.text.localeCompare(y.text, "de"));
}
