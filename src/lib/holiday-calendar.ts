import { db } from "./db";
import { berlinDate } from "./berlin";
import { computeHolidaysForYears } from "./holidays";

/** Wie viele Jahre im Voraus Feiertage vorliegen. */
const YEARS_AHEAD = 2;

/**
 * Legt die Feiertage fuer das gewaehlte Land/Bundesland neu an.
 * Vergangene Jahre bleiben unveraendert, damit alte Konten stimmig bleiben.
 */
export async function regenerateHolidays(organizationId: string, country: string, state: string | null) {
  const year = Number(berlinDate().slice(0, 4));
  const years = Array.from({ length: YEARS_AHEAD + 1 }, (_, i) => year + i);
  const holidays = computeHolidaysForYears(country, state, years).map((h) => ({ organizationId, name: h.name, date: new Date(h.date), country, state }));
  await db.$transaction([
    db.holiday.deleteMany({ where: { organizationId, date: { gte: new Date(year + "-01-01") } } }),
    db.holiday.createMany({ data: holidays }),
  ]);
}

/** Ergaenzt fehlende Folgejahre. Laeuft beim Start und danach taeglich. */
export async function extendHolidays() {
  const target = Number(berlinDate().slice(0, 4)) + YEARS_AHEAD;
  for (const org of await db.organization.findMany({ where: { deletedAt: null }, select: { id: true } })) {
    const last = await db.holiday.findFirst({ where: { organizationId: org.id }, orderBy: { date: "desc" }, select: { date: true, country: true, state: true } });
    const from = last ? last.date.getUTCFullYear() + 1 : target - YEARS_AHEAD;
    if (from > target) continue;
    const years = Array.from({ length: target - from + 1 }, (_, i) => from + i), country = last?.country ?? "DE", state = last?.state ?? null;
    await db.holiday.createMany({ data: computeHolidaysForYears(country, state, years).map((h) => ({ organizationId: org.id, name: h.name, date: new Date(h.date), country, state })) });
  }
}
