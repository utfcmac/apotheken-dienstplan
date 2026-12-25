/** Schulferien nach Bundesland: Laender, Anzeigeform und die Antwort des Dienstes. Ohne Datenbank, auch im Browser nutzbar. */
import { z } from "zod";
import { addDate, validDate } from "./berlin";

export const BUNDESLAENDER = [
  { code: "BW", name: "Baden-Württemberg" }, { code: "BY", name: "Bayern" }, { code: "BE", name: "Berlin" }, { code: "BB", name: "Brandenburg" },
  { code: "HB", name: "Bremen" }, { code: "HH", name: "Hamburg" }, { code: "HE", name: "Hessen" }, { code: "MV", name: "Mecklenburg-Vorpommern" },
  { code: "NI", name: "Niedersachsen" }, { code: "NW", name: "Nordrhein-Westfalen" }, { code: "RP", name: "Rheinland-Pfalz" }, { code: "SL", name: "Saarland" },
  { code: "SN", name: "Sachsen" }, { code: "ST", name: "Sachsen-Anhalt" }, { code: "SH", name: "Schleswig-Holstein" }, { code: "TH", name: "Thüringen" },
];
export const landName = (code: string | null | undefined) => BUNDESLAENDER.find((b) => b.code === code)?.name;
/** Neben dem Hauptland; mehr Streifen waeren im Kalender nicht mehr lesbar. */
export const MAX_WEITERE = 4;

export type Ferien = { id: string; region: string | null; name: string; from: string; to: string };
/** Je Land eine Zeile, das Hauptland zuerst. Eintraege ohne Land stehen in einer eigenen Zeile am Ende. */
export type FerienAnzeige = { laender: { code: string | null; kurz: string; name: string }[]; ferien: Ferien[] };

/** Laender, die an einem Tag Ferien haben, z. B. ["HH", "NI"]. */
export const ferienAm = (anzeige: FerienAnzeige, date: string) =>
  anzeige.laender.filter((l) => anzeige.ferien.some((f) => f.region === l.code && f.from <= date && f.to >= date)).map((l) => l.kurz);

type Zeitraum = { id: string; name: string; region: string | null; from: string; to: string };
/** Aeltere Importe zaehlen oft das Wochenende mit; so weit duerfen Beginn und Ende abweichen. */
const SPIELRAUM_TAGE = 2;
/** Laengster Treffer zuerst, sonst waere "Niedersachsen" auch "Sachsen". */
const landImNamen = (name: string) => [...BUNDESLAENDER].sort((a, b) => b.name.length - a.name.length).find((b) => name.toLowerCase().includes(b.name.toLowerCase()))?.code;

/**
 * Eigene Ferien ohne Bundesland, die sich mit geladenen decken. Nennt der Name
 * ein Land, zaehlen nur dessen Ferien. Alles andere gilt als eigener Eintrag.
 */
export function doppelteFerien<T extends Zeitraum>(eigene: T[], geladene: T[]): { eintrag: T; geladen: T }[] {
  const nah = (a: string, b: string) => a <= addDate(b, SPIELRAUM_TAGE) && b <= addDate(a, SPIELRAUM_TAGE);
  return eigene.filter((e) => e.region === null).flatMap((eintrag) => {
    const land = landImNamen(eintrag.name);
    const geladen = geladene.find((g) => (!land || g.region === land) && g.from <= eintrag.to && g.to >= eintrag.from && nah(g.from, eintrag.from) && nah(g.to, eintrag.to));
    return geladen ? [{ eintrag, geladen }] : [];
  });
}

const date = z.string().refine(validDate);
const antwort = z.array(z.object({
  startDate: date, endDate: date, type: z.string(),
  name: z.array(z.object({ language: z.string(), text: z.string().trim().min(1) })).min(1),
  groups: z.array(z.object({ code: z.string() })).nullish(),
  tags: z.array(z.string()).nullish(),
}).refine((e) => e.startDate <= e.endDate));

/**
 * Antwort von OpenHolidays lesen. Zwei Sonderfaelle gehoeren nicht in den Plan:
 * "Exception" sind Abweichungen einzelner Orte (Sylt, Helgoland, Halligen),
 * Gruppen auf "-BBS" gelten nur fuer Berufsschulen (Mecklenburg-Vorpommern).
 */
export function leseFerien(data: unknown): { name: string; from: string; to: string }[] {
  return antwort.parse(data)
    .filter((e) => e.type === "School" && !e.tags?.includes("Exception") && !(e.groups?.length && e.groups.every((g) => g.code.endsWith("-BBS"))))
    .map((e) => ({ name: (e.name.find((n) => n.language === "DE") ?? e.name[0]).text.slice(0, 100), from: e.startDate, to: e.endDate }));
}
