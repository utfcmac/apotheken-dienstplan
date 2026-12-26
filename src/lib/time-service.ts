import { z } from "zod";
import type { Prisma, TimeRecord } from "@prisma/client";
import { ApiError } from "./errors";
import { timeSchema } from "./api";
import { berlinDate, berlinTime, recordMinutes, validDate, rangeMinutes, addDate, isoWeek, minuteOfDay, overlaps, shiftRange } from "./berlin";
import { branchHolders, staffHolders } from "./access";

type Tx = Prisma.TransactionClient;

export const timeChange = z.object({
  date: z.string().refine(validDate, "Ungültiges Datum.").optional(),
  timeFrom: timeSchema.nullable().optional(), timeTo: timeSchema.nullable().optional(),
  durationHours: z.number().int().min(0).max(24).nullable().optional(),
  durationMinutes: z.number().int().min(0).max(59).nullable().optional(),
  breakMinutes: z.number().int().min(0).max(1440).optional(),
  categoryId: z.string().nullable().optional(), comment: z.string().max(1000).nullable().optional()
});
const DAY = 1440, DAY_TEXT = "An einem Tag sind höchstens 24 Stunden möglich.";
const germanDay = (date: Date) => date.toISOString().slice(0, 10).split("-").reverse().join(".");
/** Was E-Mail und Push nennen: den Tag, nie den eingegebenen Grund. */
export const correctionTeaser = (date: Date) => "Zeitbuchung vom " + germanDay(date);
/** Geleistete Zeit kann nicht in der Zukunft liegen. */
export function requirePast(date: string) {
  if (date > berlinDate()) throw new ApiError("Arbeitszeiten lassen sich nicht für künftige Tage eintragen.");
}

export function snapshot(record: TimeRecord) {
  return { date: record.date.toISOString().slice(0, 10), timeFrom: record.timeFrom, timeTo: record.timeTo, durationHours: record.durationHours, durationMinutes: record.durationMinutes, breakMinutes: record.breakSeconds / 60, categoryId: record.categoryId, comment: record.comment, updatedAt: record.updatedAt.toISOString() };
}
export async function validatedTimeChange(tx: Tx, org: string, record: TimeRecord, data: z.output<typeof timeChange>) {
  if (record.type === "WATCH" && !record.timeTo) throw new ApiError("Laufende Zeiterfassung zuerst beenden.", 409);
  if (data.categoryId && !await tx.timeCategory.findFirst({ where: { id: data.categoryId, organizationId: org } })) throw new ApiError("Kategorie nicht gefunden.");
  const effective = { ...snapshot(record), ...data };
  if (record.type !== "MANUAL_DURATION" && (!effective.timeFrom || !effective.timeTo || effective.timeFrom === effective.timeTo)) throw new ApiError("Gültigen Beginn und Ende angeben.");
  const gross = record.type === "MANUAL_DURATION" ? (effective.durationHours ?? 0) * 60 + (effective.durationMinutes ?? 0) : rangeMinutes(effective.timeFrom!, effective.timeTo!);
  if (gross > DAY) throw new ApiError(DAY_TEXT);
  if (data.date) requirePast(data.date);
  if (effective.breakMinutes > gross) throw new ApiError("Die Pause überschreitet die Arbeitszeit.");
  const { breakMinutes, date, ...fields } = data;
  const before = snapshot(record), clocksChanged = effective.timeFrom !== record.timeFrom || effective.timeTo !== record.timeTo || effective.date !== before.date;
  if (clocksChanged) await requireFreeTime(tx, org, record.userId, effective, record.id);
  if (clocksChanged || effective.breakMinutes !== before.breakMinutes || effective.durationHours !== before.durationHours || effective.durationMinutes !== before.durationMinutes) await requireDayLimit(tx, org, record.userId, effective.date, gross - effective.breakMinutes, record.id);
  return { ...fields, ...(date ? { date: new Date(date) } : {}), ...(breakMinutes !== undefined ? { breakSeconds: Math.round(breakMinutes * 60) } : {}), ...(clocksChanged ? { startedAt: null, endedAt: null } : {}) };
}

/** Hoechstens 24 Stunden je Tag, alle Buchungen der Person zusammen. */
export async function requireDayLimit(tx: Tx, orgId: string, userId: string, date: string, minutes: number, exceptId?: string) {
  const others = await tx.timeRecord.findMany({ where: { organizationId: orgId, userId, id: { not: exceptId }, date: new Date(date) } });
  if (others.reduce((sum, r) => sum + recordMinutes(r), minutes) > DAY) throw new ApiError(DAY_TEXT);
}

const startMinute = (date: string, from: string) => Date.parse(date + "T00:00:00Z") / 60000 + minuteOfDay(from);
const span = (date: string, from: string, to: string) => ({ start: startMinute(date, from), end: startMinute(date, from) + rangeMinutes(from, to) });
const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/** Dieselbe Person kann nicht zweimal gleichzeitig arbeiten; doppelte Einträge ließen sich später nicht mehr löschen. */
export async function requireFreeTime(tx: Tx, orgId: string, userId: string, record: { date: string; timeFrom: string | null; timeTo: string | null }, exceptId?: string) {
  if (!record.timeFrom || !record.timeTo) return;
  const own = span(record.date, record.timeFrom, record.timeTo);
  const others = await tx.timeRecord.findMany({
    where: { organizationId: orgId, userId, id: { not: exceptId }, timeFrom: { not: null }, timeTo: { not: null }, date: { gte: new Date(addDate(record.date, -1)), lte: new Date(addDate(record.date, 1)) } },
    select: { date: true, timeFrom: true, timeTo: true },
  });
  const clash = others.find((o) => o.timeFrom !== o.timeTo && overlaps(own, span(isoDay(o.date), o.timeFrom!, o.timeTo!)));
  if (clash) throw new ApiError(`Für diese Zeit gibt es schon einen Eintrag (${clash.timeFrom}–${clash.timeTo} Uhr).`, 409);
  const running = await tx.timeRecord.findFirst({ where: { organizationId: orgId, userId, id: { not: exceptId }, type: "WATCH", timeTo: null } });
  if (running?.timeFrom && own.end > startMinute(isoDay(running.date), running.timeFrom)) throw new ApiError(`Die Stempeluhr läuft seit ${germanDay(running.date)}, ${running.timeFrom} Uhr. Bitte zuerst ausstempeln.`, 409);
}

/** Eingestempelt wird nicht in eine Zeit, die schon eingetragen ist. */
export async function requireFreeNow(tx: Tx, orgId: string, userId: string, now: Date) {
  const date = berlinDate(now), minute = startMinute(date, berlinTime(now));
  const others = await tx.timeRecord.findMany({ where: { organizationId: orgId, userId, timeFrom: { not: null }, timeTo: { not: null }, date: { gte: new Date(addDate(date, -1)), lte: new Date(date) } }, select: { date: true, timeFrom: true, timeTo: true } });
  const clash = others.find((o) => { const s = span(isoDay(o.date), o.timeFrom!, o.timeTo!); return s.start <= minute && minute < s.end; });
  if (clash) throw new ApiError(`Für diese Zeit gibt es schon einen Eintrag (${clash.timeFrom}–${clash.timeTo} Uhr).`, 409);
}

/** Knapp unter 24 Stunden, damit Beginn und Ende verschiedene Uhrzeiten haben. */
const LONGEST_CLOCK = DAY - 1;
/**
 * Ende einer Stempelung. Eine vergessene Uhr zaehlt hoechstens bis zum naechsten
 * Eintrag und nur so lange, dass der Tag insgesamt nicht ueber 24 Stunden kommt.
 */
export async function clockEnd(tx: Tx, record: TimeRecord, now: Date): Promise<{ endedAt: Date; breakSeconds: number; shortened: boolean }> {
  const { organizationId, userId } = record, started = record.startedAt!.getTime(), date = isoDay(record.date), start = startMinute(date, record.timeFrom!);
  const others = await tx.timeRecord.findMany({ where: { organizationId, userId, id: { not: record.id }, date: { gte: record.date, lte: new Date(addDate(date, 1)) } } });
  const next = others.filter((o) => o.timeFrom && o.timeTo && o.timeFrom !== o.timeTo).map((o) => startMinute(isoDay(o.date), o.timeFrom!)).filter((s) => s >= start);
  let end = Math.min(now.getTime(), started + Math.min(LONGEST_CLOCK, ...next.map((s) => s - start)) * 60_000);
  const breakAt = (at: number) => record.breakSeconds + (record.pauseStartedAt ? Math.max(0, Math.round((at - record.pauseStartedAt.getTime()) / 1000)) : 0);
  const left = DAY - others.filter((o) => isoDay(o.date) === date).reduce((sum, o) => sum + recordMinutes(o), 0);
  const over = (end - started) / 60_000 - breakAt(end) / 60 - Math.max(0, left);
  if (over > 0) end = Math.max(started, end - over * 60_000);
  return { endedAt: new Date(end), breakSeconds: Math.min(breakAt(end), Math.round((end - started) / 1000)), shortened: end < now.getTime() };
}

/**
 * Zuordnungsregel fuer Zeitbuchungen:
 * Eine Buchung gehoert zu dem Standort der veroeffentlichten Schicht, der die
 * Person zugewiesen war und mit der sich die Buchung zeitlich ueberschneidet
 * (Ortszeit Europe/Berlin). Buchungen ohne Uhrzeiten werden ueber den
 * Kalendertag verglichen. Nur wenn genau ein Standort in Frage kommt, wird er
 * zurueckgegeben; sonst null (dann nur fuer die Person und Admins sichtbar).
 */
export async function branchForTime(tx: Tx, orgId: string, userId: string, record: { date: string; timeFrom: string | null; timeTo: string | null }): Promise<string | null> {
  const weeks = [isoWeek(addDate(record.date, -1)), isoWeek(record.date), isoWeek(addDate(record.date, 1))];
  const bookings = await tx.booking.findMany({
    where: { userId, shift: { deletedAt: null, schedule: { organizationId: orgId, deletedAt: null, isPublic: true, branchId: { not: null }, OR: weeks.map((w) => ({ year: w.year, weekNumber: w.weekNumber })) } } },
    include: { shift: { include: { schedule: true } } },
  });
  const candidates = new Set<string>();
  for (const booking of bookings) {
    const range = shiftRange(booking.shift);
    const branchId = booking.shift.schedule.branchId!;
    if (record.timeFrom) {
      const start = Date.parse(record.date + "T00:00:00Z") / 60000 + minuteOfDay(record.timeFrom);
      const length = record.timeTo ? rangeMinutes(record.timeFrom, record.timeTo) || 1440 : 1;
      if (overlaps({ start, end: start + length }, range)) candidates.add(branchId);
    } else if (range.date === record.date) {
      candidates.add(branchId);
    }
  }
  return candidates.size === 1 ? [...candidates][0] : null;
}

/**
 * Wer eine Zeitkorrektur entscheidet: Admins sowie Manager mit
 * "Zeiterfassung bearbeiten" am Standort der Buchung UND "Stunden einsehen"
 * fuer die Person.
 */
export async function timeReviewers(tx: Tx, orgId: string, record: { userId: string; branchId: string | null }): Promise<string[]> {
  const admins = await branchHolders(tx, orgId, null, [], true);
  if (!record.branchId) return admins;
  const [atBranch, forPerson] = await Promise.all([
    branchHolders(tx, orgId, record.branchId, ["EDIT_TIME"], false),
    staffHolders(tx, orgId, record.userId, "VIEW_HOURS"),
  ]);
  const person = new Set(forPerson);
  return [...new Set([...admins, ...atBranch.filter((id) => person.has(id))])].filter((id) => id !== record.userId);
}
