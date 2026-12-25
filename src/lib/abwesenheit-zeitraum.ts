/** Adressen und Zeiträume der Abwesenheits-Ansichten. Ein Monat ist der gemeinsame Anker, damit der Zeitraum beim Wechsel der Ansicht passt. */
import { addDate, berlinDate } from "./berlin";
import { leseMonat, monatAm, monatText, monatVersetzt, type Monat } from "./plan-zeitraum";
import { monthNamesLong } from "./utils/calendar";

export type Stufe = "monat" | "quartal" | "jahr";
export type AbwesenheitsAnsicht = "liste" | Stufe;

const MONATE: Record<Stufe, number> = { monat: 1, quartal: 3, jahr: 12 };

/** Erster Monat des Zeitraums, in dem der Monat liegt. */
export const ersterMonat = (stufe: Stufe, m: Monat): Monat => ({ year: m.year, month: m.month - ((m.month - 1) % MONATE[stufe]) });

/** Erster und letzter Tag des Zeitraums. */
export function spanneVon(stufe: Stufe, m: Monat): { von: string; bis: string } {
  const start = ersterMonat(stufe, m), danach = monatVersetzt(start, MONATE[stufe]);
  const erster = (x: Monat) => `${x.year}-${String(x.month).padStart(2, "0")}-01`;
  return { von: erster(start), bis: addDate(erster(danach), -1) };
}

export const versetzt = (stufe: Stufe, m: Monat, um: number) => monatVersetzt(m, um * MONATE[stufe]);

export function titelVon(stufe: Stufe, m: Monat): string {
  if (stufe === "monat") return monthNamesLong[m.month - 1] + " " + m.year;
  return stufe === "quartal" ? `${Math.ceil(m.month / 3)}. Quartal ${m.year}` : String(m.year);
}

export function leseAnsicht(text: string | null): AbwesenheitsAnsicht {
  return text === "monat" || text === "quartal" || text === "jahr" ? text : "liste";
}

/** Monat aus der Adresse; Unlesbares und Jahre ohne Kalender ergeben den laufenden. */
export function leseAnker(text: string | null, heute = berlinDate()): Monat {
  const m = leseMonat(text);
  return m && m.year >= 2000 && m.year <= 2100 ? m : monatAm(heute);
}

export const abwesenheitsPfad = (ansicht: AbwesenheitsAnsicht, m: Monat) => `/employees/absences?ansicht=${ansicht}&monat=${monatText(m)}`;
