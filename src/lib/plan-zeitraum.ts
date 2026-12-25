/**
 * Adressen und Zeiträume der Dienstplan-Ansichten. Alle Ansichten rechnen
 * hiermit, damit Woche, Monat und Standort beim Wechsel zusammenpassen.
 */
import { addDate, berlinDate, isoWeek, weekDate } from "./berlin";

/** "classic" ist eine Darstellungsvariante der Planung. */
export type Ansicht = "flexible" | "employee" | "classic" | "month";
export type Woche = { weekNumber: number; year: number };
/** month: 1 bis 12 */
export type Monat = { month: number; year: number };

const zweistellig = (n: number) => String(n).padStart(2, "0");

export const wocheText = (w: Woche) => zweistellig(w.weekNumber) + "-" + w.year;
export const monatText = (m: Monat) => zweistellig(m.month) + "-" + m.year;
export const gleicheWoche = (a: Woche, b: Woche) => a.weekNumber === b.weekNumber && a.year === b.year;
export const gleicherMonat = (a: Monat, b: Monat) => a.month === b.month && a.year === b.year;

/** "49-2026"; null, wenn es diese Woche in dem Jahr nicht gibt. */
export function leseWoche(text: string | null | undefined): Woche | null {
  const m = text?.match(/^(\d{1,2})-(\d{4})$/);
  if (!m) return null;
  const woche = { weekNumber: Number(m[1]), year: Number(m[2]) };
  return woche.weekNumber > 0 && gleicheWoche(isoWeek(weekDate(woche.year, woche.weekNumber, 4)), woche) ? woche : null;
}

/** "12-2026" */
export function leseMonat(text: string | null | undefined): Monat | null {
  const m = text?.match(/^(\d{1,2})-(\d{4})$/);
  const month = Number(m?.[1]);
  return m && month >= 1 && month <= 12 ? { month, year: Number(m[2]) } : null;
}

export const wocheAm = (datum: string): Woche => isoWeek(datum);
export const monatAm = (datum: string): Monat => ({ month: Number(datum.slice(5, 7)), year: Number(datum.slice(0, 4)) });

export function wocheVersetzt(w: Woche, um: number): Woche {
  return isoWeek(addDate(weekDate(w.year, w.weekNumber, 4), um * 7));
}

export function monatVersetzt(m: Monat, um: number): Monat {
  const index = m.year * 12 + m.month - 1 + um;
  return { month: (index % 12) + 1, year: Math.floor(index / 12) };
}

/** Alle Wochen, die mindestens einen Tag im Monat haben. */
export function wochenImMonat(m: Monat): Woche[] {
  const naechster = monatVersetzt(m, 1);
  const letzterTag = addDate(`${naechster.year}-${zweistellig(naechster.month)}-01`, -1);
  const wochen: Woche[] = [];
  for (let w = isoWeek(`${m.year}-${zweistellig(m.month)}-01`); weekDate(w.year, w.weekNumber, 1) <= letzterTag; w = wocheVersetzt(w, 1)) wochen.push(w);
  return wochen;
}

/** Eine Woche gehoert zu genau einem Monat: dem ihres Donnerstags, die laufende Woche zum heutigen. */
export function monatZurWoche(w: Woche, heute = berlinDate()): Monat {
  return monatAm(gleicheWoche(w, isoWeek(heute)) ? heute : weekDate(w.year, w.weekNumber, 4));
}

/**
 * Woche, die beim Wechsel aus dem Monat gezeigt wird: die zuletzt angesehene,
 * sonst die laufende, sonst die erste, die ueberwiegend in diesem Monat liegt.
 */
export function wocheZumMonat(m: Monat, zuletzt: Woche | null, heute = berlinDate()): Woche {
  if (zuletzt && wochenImMonat(m).some((w) => gleicheWoche(w, zuletzt))) return zuletzt;
  if (gleicherMonat(m, monatAm(heute))) return isoWeek(heute);
  return isoWeek(`${m.year}-${zweistellig(m.month)}-04`);
}

/** Adresse einer Ansicht. "woche" merkt sich im Monatsplan die zuletzt angesehene Woche. */
export function planPfad(ansicht: Ansicht, zeitraum: string, { standort, woche, tag }: { standort?: string | null; woche?: Woche | null; tag?: string } = {}): string {
  const suche = new URLSearchParams();
  if (standort) suche.set("standort", standort);
  if (woche && ansicht === "month") suche.set("woche", wocheText(woche));
  return `/schedule/${ansicht}/${zeitraum}${suche.size ? "?" + suche : ""}${tag ? "#tag-" + tag : ""}`;
}
