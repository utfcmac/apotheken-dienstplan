/**
 * Pruefregeln fuer einen Wochenplan - reine Funktionen ohne Datenbank.
 *
 * Alles hier sind Hinweise: Sie blockieren weder Einteilung noch
 * Veroeffentlichung, denn im Alltag gibt es begruendete Ausnahmen. Die
 * Verantwortung fuer Arbeitszeit- und Apothekenrecht bleibt beim Betrieb.
 */
import { minuteOfDay, netMinutes, creditedMinutes, pauseMinutes, weekdayOf } from "./berlin";

export const REST_MINUTES = 11 * 60;
export const MAX_DAY_MINUTES = 10 * 60;
export const MAX_WEEK_MINUTES = 48 * 60;
const DAY = 1440;

export type OpeningHours = Record<string, [string, string][]>;
export type StaffingRuleInput = { id: string; qualification: string | null; minCount: number; days: number[]; timeFrom: string | null; timeTo: string | null };
export type CheckShift = {
  id: string; date: string; start: number; end: number; kind: "REGULAR" | "NIGHT_DUTY";
  shiftFrom: string; shiftTo: string; pauseOption: string; pauseValue: number; creditMinutes: number | null;
  /** Nur wirksam eingeteilte Personen. */
  userIds: string[];
};
export type PlanIssue = {
  key: string;
  level: "error" | "warn" | "info";
  kind: "coverage" | "rest" | "day" | "week" | "break" | "contract";
  date: string;
  userId?: string;
  text: string;
};

/** Uhrzeit zu Minuten seit Mitternacht; auch ueber den Tag hinaus. */
export const clock = (minutes: number) => {
  const m = ((minutes % DAY) + DAY) % DAY;
  return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
};
export const hoursText = (minutes: number) => (minutes / 60).toLocaleString("de-DE", { maximumFractionDigits: 2 }) + " Std.";
export const norm = (s: string) => s.trim().toLocaleLowerCase("de-DE");

/** Eine Regel darf mehrere gleichwertige Qualifikationen nennen, durch Komma getrennt. */
export function satisfies(rule: string | null, qualifications: string[]): boolean {
  if (!rule) return true;
  const have = new Set(qualifications.map(norm));
  return rule.split(",").some((q) => have.has(norm(q)));
}

export type Need = { rule: StaffingRuleInput; date: string; start: number; end: number };

/** Zeitraeume, in denen eine Regel gilt. An Feiertagen ist geschlossen. */
export function needs(dates: string[], opening: OpeningHours, rules: StaffingRuleInput[], holidays: Set<string>): Need[] {
  const result: Need[] = [];
  for (const date of dates) {
    if (holidays.has(date)) continue;
    const day = weekdayOf(date), base = Date.parse(date) / 60000;
    for (const rule of rules) {
      if (!rule.days.includes(day)) continue;
      const spans: [string, string][] = rule.timeFrom && rule.timeTo ? [[rule.timeFrom, rule.timeTo]] : opening[String(day)] ?? [];
      for (const [from, to] of spans) {
        const start = base + minuteOfDay(from);
        let end = base + minuteOfDay(to);
        if (end <= start) end += DAY;
        result.push({ rule, date, start, end });
      }
    }
  }
  return result;
}

/** Teilstuecke eines Bedarfs, in denen sich die Besetzung nicht aendert. */
export function segments(need: Need, shifts: { start: number; end: number }[]): [number, number][] {
  const cuts = new Set([need.start, need.end]);
  for (const s of shifts) for (const t of [s.start, s.end]) if (t > need.start && t < need.end) cuts.add(t);
  const sorted = [...cuts].sort((a, b) => a - b);
  return sorted.slice(1).map((end, i) => [sorted[i], end]);
}

export type Gap = { need: Need; start: number; end: number; have: number };

/** Zeitraeume, in denen weniger passende Personen eingeteilt sind, als eine Regel verlangt. */
export function coverageGaps(all: Need[], shifts: CheckShift[], qualifications: Map<string, string[]>): Gap[] {
  return all.flatMap((need) => {
    const gaps: Gap[] = [];
    for (const [start, end] of segments(need, shifts)) {
      const people = new Set<string>();
      for (const s of shifts) if (s.start <= start && s.end >= end) for (const u of s.userIds) if (satisfies(need.rule.qualification, qualifications.get(u) ?? [])) people.add(u);
      if (people.size >= need.rule.minCount) continue;
      const last = gaps[gaps.length - 1];
      if (last && last.end === start && last.have === people.size) last.end = end;
      else gaps.push({ need, start, end, have: people.size });
    }
    return gaps;
  });
}

export function coverageIssues(all: Need[], shifts: CheckShift[], qualifications: Map<string, string[]>): PlanIssue[] {
  return coverageGaps(all, shifts, qualifications).map(({ need, start, end, have }) => {
    const who = need.rule.qualification?.split(",").map((q) => q.trim()).join(" oder ") ?? "Personen";
    const text = need.rule.minCount === 1 ? `Kein ${who === "Personen" ? "Personal" : who} eingeteilt` : `${have} von ${need.rule.minCount} ${who} eingeteilt`;
    return { key: `coverage:${need.rule.id}:${start}`, level: "error", kind: "coverage", date: need.date, text: `${text}: ${clock(start)}–${clock(end)} Uhr` };
  });
}

/**
 * Arbeitszeit einer Person. shifts enthaelt auch die Nachbarwochen, damit
 * Ruhezeiten ueber den Wochenwechsel stimmen; gemeldet wird nur, was die
 * angezeigten Tage betrifft.
 */
export function personIssues(person: { userId: string; name: string; weeklyMinutes: number | null }, shifts: CheckShift[], dates: string[]): PlanIssue[] {
  const issues: PlanIssue[] = [], inWeek = new Set(dates), { userId, name } = person;
  const own = shifts.filter((s) => s.userIds.includes(userId)).sort((a, b) => a.start - b.start);
  const byDay = new Map<string, CheckShift[]>();
  for (const s of own) byDay.set(s.date, [...(byDay.get(s.date) ?? []), s]);
  const days = [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b));

  days.forEach(([date, list], i) => {
    const previous = days[i - 1]?.[1];
    if (previous && inWeek.has(date)) {
      const last = previous.reduce((a, b) => (b.end > a.end ? b : a));
      const rest = list[0].start - last.end;
      if (rest < REST_MINUTES) issues.push({ key: `rest:${userId}:${date}`, level: "warn", kind: "rest", date, userId, text: `${name}: nur ${hoursText(Math.max(0, rest))} Ruhe ${last.kind === "NIGHT_DUTY" ? "nach dem Notdienst" : "vor dem Dienst"} (üblich sind 11)` });
    }
    if (!inWeek.has(date)) return;
    const regular = list.filter((s) => s.kind === "REGULAR");
    const net = regular.reduce((sum, s) => sum + netMinutes(s), 0);
    if (net > MAX_DAY_MINUTES) issues.push({ key: `day:${userId}:${date}`, level: "warn", kind: "day", date, userId, text: `${name}: ${hoursText(net)} Arbeitszeit an einem Tag (höchstens 10)` });
    // Luecken zwischen Teildiensten zaehlen als Pause.
    const span = regular.length ? regular[regular.length - 1].end - regular[0].start : 0;
    const gross = regular.reduce((sum, s) => sum + (s.end - s.start), 0);
    const pause = regular.reduce((sum, s) => sum + pauseMinutes(s), 0) + Math.max(0, span - gross);
    const required = net > 540 ? 45 : net > 360 ? 30 : 0;
    if (pause < required) issues.push({ key: `break:${userId}:${date}`, level: "warn", kind: "break", date, userId, text: `${name}: ${pause ? `nur ${pause} Min.` : "keine"} Pause geplant (mindestens ${required} Min.)` });
  });

  const week = own.filter((s) => inWeek.has(s.date));
  const worked = week.filter((s) => s.kind === "REGULAR").reduce((sum, s) => sum + netMinutes(s), 0);
  if (worked > MAX_WEEK_MINUTES) issues.push({ key: `week:${userId}`, level: "warn", kind: "week", date: dates[0], userId, text: `${name}: ${hoursText(worked)} in dieser Woche (im Schnitt höchstens 48)` });
  if (person.weeklyMinutes !== null) {
    const over = week.reduce((sum, s) => sum + creditedMinutes(s), 0) - person.weeklyMinutes;
    if (over >= 60) issues.push({ key: `contract:${userId}`, level: "info", kind: "contract", date: dates[0], userId, text: `${name}: ${hoursText(over)} über der Vertragszeit` });
  }
  return issues;
}
