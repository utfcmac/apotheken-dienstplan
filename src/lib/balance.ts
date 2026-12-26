/**
 * Stundenkonto und Urlaubskonto.
 *
 * Tagessoll = Wochenstunden / Arbeitstage an vereinbarten Arbeitstagen, sonst 0.
 * Feiertage und genehmigte Abwesenheiten haben kein Soll - ausser beim
 * Ueberstundenabbau, dort sinkt das Konto.
 */
import { db } from "./db";
import { addDate, berlinDate, creditedMinutes, recordMinutes, weekDate, weekdayOf } from "./berlin";

const iso = (d: Date) => d.toISOString().slice(0, 10);

export type Contract = { validFrom: string; hoursPerWeek: number; workDays: number[] };
export type AbsenceSpan = { from: string; to: string; usesBalance: boolean; isVacation: boolean; approved: boolean };

export function contractAt(contracts: Contract[], date: string): Contract {
  let current = contracts[0];
  for (const c of contracts) if (c.validFrom <= date) current = c;
  return current;
}
/** Soll eines Tages ohne Feiertage und Abwesenheiten. */
export function plainTarget(contracts: Contract[], date: string): number {
  const c = contractAt(contracts, date);
  return c.workDays.includes(weekdayOf(date)) ? (c.hoursPerWeek * 60) / c.workDays.length : 0;
}
export function dailyTarget(contracts: Contract[], absences: AbsenceSpan[], holidays: Set<string>, date: string): number {
  if (holidays.has(date) || absences.some((x) => x.approved && !x.usesBalance && x.from <= date && x.to >= date)) return 0;
  return plainTarget(contracts, date);
}
/** Krank, Fortbildung und Aehnliches: Der Tag ist schon frei und kostet weder Urlaub noch Stunden. */
const freesDay = (x: Pick<AbsenceSpan, "isVacation" | "usesBalance">) => !x.isVacation && !x.usesBalance;
/**
 * Urlaubstage eines Jahres: nur vereinbarte Arbeitstage, keine Feiertage, jeder
 * Tag einmal. Wer an einem Tag schon genehmigt anders fehlt, etwa krank,
 * verbraucht dafuer keinen Urlaub.
 */
export function vacationDays(contracts: Contract[], absences: AbsenceSpan[], holidays: Set<string>, year: number, approved: boolean): number {
  const days = new Set<string>(), free = absences.filter((x) => x.approved && freesDay(x));
  const first = year + "-01-01", last = year + "-12-31";
  for (const x of absences) {
    if (!x.isVacation || x.approved !== approved) continue;
    for (let d = x.from < first ? first : x.from; d <= x.to && d <= last; d = addDate(d, 1)) if (!holidays.has(d) && plainTarget(contracts, d) > 0 && !free.some((f) => f.from <= d && f.to >= d)) days.add(d);
  }
  return days.size;
}

type MemberRow = { id: string; userId: string; targetHoursPerWeek: number; workDays: number[]; joinedAt: Date; balanceStart: Date | null; balanceStartMinutes: number; contracts: { validFrom: Date; hoursPerWeek: number; workDays: number[] }[] };
export const contractInclude = { contracts: { orderBy: { validFrom: "asc" as const } } };

export function contractsOf(m: Pick<MemberRow, "targetHoursPerWeek" | "workDays" | "contracts">): Contract[] {
  const list = m.contracts.map((c) => ({ validFrom: iso(c.validFrom), hoursPerWeek: c.hoursPerWeek, workDays: c.workDays }));
  return list.length ? list : [{ validFrom: "1970-01-01", hoursPerWeek: m.targetHoursPerWeek, workDays: m.workDays }];
}
export function balanceStartOf(m: Pick<MemberRow, "balanceStart" | "joinedAt">): string {
  return m.balanceStart ? iso(m.balanceStart) : berlinDate(m.joinedAt);
}

export async function holidaySet(orgId: string): Promise<Set<string>> {
  return new Set((await db.holiday.findMany({ where: { organizationId: orgId }, select: { date: true } })).map((h) => iso(h.date)));
}

/** Was ein Eintrag mit dem Urlaub des neuen macht, wenn beide denselben Tag betreffen. */
export function overlapNote(planned: Pick<AbsenceSpan, "isVacation" | "usesBalance">, existing: Pick<AbsenceSpan, "isVacation" | "usesBalance" | "approved">): string | null {
  if (planned.isVacation && existing.isVacation) return "Zählt nur einmal als Urlaub.";
  if (planned.isVacation && freesDay(existing)) return existing.approved ? "Zählt nicht als Urlaub." : "Wird das genehmigt, zählt es nicht als Urlaub.";
  if (existing.isVacation && freesDay(planned)) return "Zählt dann nicht mehr als Urlaub.";
  return null;
}

export async function absencesOf(orgId: string, userIds: string[], excludeId?: string): Promise<Map<string, AbsenceSpan[]>> {
  const rows = await db.absence.findMany({
    where: { userId: { in: userIds }, status: { in: ["APPROVED", "PENDING"] }, category: { organizationId: orgId }, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { userId: true, dateFrom: true, dateTo: true, status: true, category: { select: { usesBalance: true, isVacation: true } } },
  });
  const map = new Map<string, AbsenceSpan[]>(userIds.map((id) => [id, []]));
  for (const r of rows) map.get(r.userId)!.push({ from: iso(r.dateFrom), to: iso(r.dateTo), approved: r.status === "APPROVED", usesBalance: r.category.usesBalance, isVacation: r.category.isVacation });
  return map;
}

export type Account = { target: number; balance: number | null; until: string };

/**
 * Soll des Zeitraums und Kontostand am Ende (laufende Zeitraeume: bis gestern,
 * damit ein noch nicht erfasster Tag nicht als Minus erscheint).
 */
export async function accounts(orgId: string, members: MemberRow[], first: string, last: string): Promise<Map<string, Account>> {
  const ids = members.map((m) => m.userId);
  const yesterday = addDate(berlinDate(), -1), until = last < yesterday ? last : yesterday;
  const [settings, holidays, absences, records, bookings, entries] = await Promise.all([
    db.timeSettings.findUnique({ where: { organizationId: orgId }, select: { balanceSource: true } }),
    holidaySet(orgId),
    absencesOf(orgId, ids),
    db.timeRecord.findMany({ where: { organizationId: orgId, userId: { in: ids }, date: { lte: new Date(until) } } }),
    db.booking.findMany({
      where: { userId: { in: ids }, shift: { deletedAt: null, schedule: { organizationId: orgId, deletedAt: null, isPublic: true, year: { lte: Number(until.slice(0, 4)) + 1 } } } },
      include: { shift: { include: { schedule: { select: { year: true, weekNumber: true } } } } },
    }),
    db.balanceEntry.findMany({ where: { organizationId: orgId, userId: { in: ids }, status: "APPROVED", date: { lte: new Date(until) } }, select: { userId: true, date: true, minutes: true } }),
  ]);
  const planned = settings?.balanceSource === "PLANNED";
  const result = new Map<string, Account>();
  for (const m of members) {
    const contracts = contractsOf(m), away = absences.get(m.userId) ?? [], start = balanceStartOf(m);
    let target = 0;
    for (let d = first; d <= last; d = addDate(d, 1)) target += dailyTarget(contracts, away, holidays, d);
    let balance: number | null = null;
    if (start <= last) {
      balance = m.balanceStartMinutes;
      for (let d = start; d <= until; d = addDate(d, 1)) balance -= dailyTarget(contracts, away, holidays, d);
      const counts = (d: string) => d >= start && d <= until;
      if (planned) {
        for (const b of bookings) {
          if (b.userId !== m.userId) continue;
          const d = weekDate(b.shift.schedule.year, b.shift.schedule.weekNumber, b.shift.dayOfWeek);
          if (counts(d) && !away.some((x) => x.approved && x.from <= d && x.to >= d)) balance += creditedMinutes(b.shift);
        }
        // Ohne Zeiterfassung kommen Abweichungen vom Plan nur ueber genehmigte Buchungen.
        for (const e of entries) if (e.userId === m.userId && counts(iso(e.date))) balance += e.minutes;
      } else for (const r of records) if (r.userId === m.userId && counts(iso(r.date))) balance += recordMinutes(r);
      balance = Math.round(balance);
    }
    result.set(m.userId, { target: Math.round(target), balance, until });
  }
  return result;
}

/** Urlaubskonto einer Person je Jahr; leer, wenn kein Anspruch hinterlegt ist. */
export async function vacationAccount(orgId: string, userId: string, years: number[]) {
  const [member, spans, holidays] = await Promise.all([
    db.organizationMember.findFirst({ where: { organizationId: orgId, userId, isActive: true }, include: { ...contractInclude, vacationYears: { where: { year: { in: years } } } } }),
    absencesOf(orgId, [userId]), holidaySet(orgId),
  ]);
  if (!member) return [];
  const contracts = contractsOf(member), own = spans.get(userId) ?? [];
  return years.flatMap((year) => {
    const special = member.vacationYears.find((v) => v.year === year), entitled = special?.days ?? member.vacationDays;
    if (entitled === null) return [];
    const total = entitled + (special?.carryOver ?? 0), taken = vacationDays(contracts, own, holidays, year, true);
    return [{ year, total, taken, requested: vacationDays(contracts, own, holidays, year, false), remaining: total - taken }];
  });
}
