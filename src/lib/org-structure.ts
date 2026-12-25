import { z } from "zod";
import { minuteOfDay } from "./berlin";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Zeit bitte als HH:mm eingeben.");
const span = z.tuple([time, time]).refine(([from, to]) => minuteOfDay(from) < minuteOfDay(to), "Öffnungszeit: Ende muss nach dem Beginn liegen.");
const weekday = z.enum(["1", "2", "3", "4", "5", "6", "7"]);

export const openingHoursInput = z.partialRecord(weekday, z.array(span).max(3)).refine(
  (days) => Object.values(days).every((spans) => !spans || [...spans].sort().every((s, i, all) => !i || all[i - 1][1] <= s[0])),
  "Öffnungszeiten überschneiden sich."
);

export const staffingRuleInput = z.object({
  qualification: z.string().trim().max(200).nullable().transform((q) => q || null),
  minCount: z.number().int().min(1).max(50),
  days: z.array(z.number().int().min(1).max(7)).min(1, "Mindestens einen Wochentag wählen.").max(7),
  timeFrom: time.nullable().default(null),
  timeTo: time.nullable().default(null),
}).refine((r) => !r.timeFrom === !r.timeTo, "Bitte Beginn und Ende angeben oder beide leer lassen.");

const branchFields = {
  name: z.string().trim().min(1, "Name fehlt.").max(100),
  address: z.string().max(500),
  meetingPoint: z.string().max(500),
  notes: z.string().max(2000),
  positions: z.array(z.string().trim().min(1).max(100)).max(30),
  isActive: z.boolean(),
  openingHours: openingHoursInput,
};
const rules = z.array(staffingRuleInput).max(30).optional();

export const branchInput = z.object({
  ...branchFields,
  address: branchFields.address.default(""),
  meetingPoint: branchFields.meetingPoint.default(""),
  notes: branchFields.notes.default(""),
  positions: branchFields.positions.default([]),
  isActive: branchFields.isActive.default(true),
  openingHours: branchFields.openingHours.default({}),
  rules,
});

/** Aenderung einzelner Felder - ohne Standardwerte, damit nichts ueberschrieben wird. Regeln werden als ganze Liste ersetzt. */
export const branchPatch = z.object(branchFields).partial().extend({ id: z.string().min(1), rules });
