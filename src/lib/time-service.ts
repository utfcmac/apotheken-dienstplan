import { z } from "zod";
import type { Prisma, TimeRecord } from "@prisma/client";
import { ApiError } from "./errors";
import { timeSchema } from "./api";
import { berlinDate, recordMinutes, validDate, rangeMinutes, addDate, isoWeek, minuteOfDay, overlaps, shiftRange } from "./berlin";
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
/** Was E-Mail und Push nennen: den Tag, nie den eingegebenen Grund. */
export const correctionTeaser = (date: Date) => "Zeitbuchung vom " + date.toISOString().slice(0, 10).split("-").reverse().join(".");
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

/** Dieselbe Person kann nicht zweimal gleichzeitig arbeiten; doppelte Einträge ließen sich später nicht mehr löschen. */
export async function requireFreeTime(tx: Tx, orgId: string, userId: string, record: { date: string; timeFrom: string | null; timeTo: string | null }, exceptId?: string) {
  if (!record.timeFrom || !record.timeTo) return;
  const span = (date: string, from: string, to: string) => {
    const start = Date.parse(date + "T00:00:00Z") / 60000 + minuteOfDay(from);
    return { start, end: start + rangeMinutes(from, to) };
  };
  const own = span(record.date, record.timeFrom, record.timeTo);
  const others = await tx.timeRecord.findMany({
    where: { organizationId: orgId, userId, id: { not: exceptId }, timeFrom: { not: null }, timeTo: { not: null }, date: { gte: new Date(addDate(record.date, -1)), lte: new Date(addDate(record.date, 1)) } },
    select: { date: true, timeFrom: true, timeTo: true },
  });
  const clash = others.find((o) => o.timeFrom !== o.timeTo && overlaps(own, span(o.date.toISOString().slice(0, 10), o.timeFrom!, o.timeTo!)));
  if (clash) throw new ApiError(`Für diese Zeit gibt es schon einen Eintrag (${clash.timeFrom}–${clash.timeTo} Uhr).`, 409);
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
