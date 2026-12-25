/** Kalenderformat iCalendar (RFC 5545): Schichten ausgeben, Zeitraeume einlesen. */
import { addDate, validDate } from "./berlin";

const escape = (s: string) => s.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
/** Zeilen duerfen hoechstens 75 Byte lang sein; Fortsetzung mit Leerzeichen. */
function fold(line: string): string {
  const out: string[] = [];
  let current = "", size = 0;
  for (const char of line) {
    const bytes = Buffer.byteLength(char);
    if (size + bytes > 74) { out.push(current); current = " "; size = 1; }
    current += char; size += bytes;
  }
  return [...out, current].join("\r\n");
}
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";

/** Ortszeit in Berlin (Minuten seit 1970, ohne Zeitzone gerechnet) als echter Zeitpunkt. */
export function berlinInstant(minutes: number): Date {
  const wall = minutes * 60_000;
  const offset = (t: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(t).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - t;
  };
  const guess = wall - offset(wall);
  return new Date(wall - offset(guess));
}

export type CalendarEvent = { id: string; start: number; end: number; title: string; location: string | null };
export function calendar(name: string, events: CalendarEvent[], now = new Date()): string {
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Apotheken-Dienstplan//DE", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:" + escape(name), "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H",
    ...events.flatMap((e) => [
      "BEGIN:VEVENT", "UID:" + e.id + "@apotheken-dienstplan", "DTSTAMP:" + stamp(now), "DTSTART:" + stamp(berlinInstant(e.start)), "DTEND:" + stamp(berlinInstant(e.end)),
      "SUMMARY:" + escape(e.title), ...(e.location ? ["LOCATION:" + escape(e.location)] : []), "END:VEVENT",
    ]),
    "END:VCALENDAR", "",
  ].map(fold).join("\r\n");
}

/** Ganztaegige Eintraege aus einer Kalenderdatei, z. B. Schulferien. Das Ende ist dort ausschliesslich. */
export function parsePeriods(text: string): { name: string; dateFrom: string; dateTo: string }[] {
  const lines = text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/), result: { name: string; dateFrom: string; dateTo: string }[] = [];
  let current: Record<string, string> | null = null;
  const day = (v: string) => v.slice(0, 4) + "-" + v.slice(4, 6) + "-" + v.slice(6, 8);
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") { current = {}; continue; }
    if (line === "END:VEVENT" && current) {
      const from = day(current.DTSTART ?? ""), wholeDay = !(current.DTEND ?? "").includes("T");
      const end = current.DTEND ? day(current.DTEND) : "";
      const to = validDate(end) ? (wholeDay ? addDate(end, -1) : end) : from;
      const name = (current.SUMMARY ?? "").replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim().slice(0, 100);
      if (name && validDate(from) && validDate(to)) result.push({ name, dateFrom: from, dateTo: to < from ? from : to });
      current = null;
      continue;
    }
    const match = current && /^(DTSTART|DTEND|SUMMARY)(?:;[^:]*)?:(.*)$/.exec(line);
    if (match) current![match[1]] = match[2];
  }
  return result;
}
