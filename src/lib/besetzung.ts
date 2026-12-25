/**
 * Wie viele Personen wann vor Ort sind - reine Funktionen ohne Datenbank.
 * Luecken kommen aus coverageGaps in checks.ts, damit Kurve und Hinweise
 * ueber dem Plan nie Verschiedenes sagen.
 *
 * Alle Zeiten sind Minuten seit Mitternacht des jeweiligen Tages. Pausen
 * haben im Plan nur eine Dauer, keine Uhrzeit, und fehlen deshalb hier.
 */
import { minuteOfDay, weekdayOf } from "./berlin";
import { clock, coverageGaps, type CheckShift, type Gap, type Need, type OpeningHours } from "./checks";

const TAG = 1440;

export type Spanne = { von: number; bis: number };
/** Abschnitt mit gleichbleibender Besetzung. soll: Mindestzahl aller Personen, null ohne solche Regel. */
export type Stufe = Spanne & { anzahl: number; soll: number | null; geregelt: boolean; luecke: boolean };
export type Luecke = Spanne & { fehlt: number; vorhanden: number; qualifikation: string | null; text: string };
export type TagesBesetzung = {
  date: string;
  /** Hat die Woche dieses Tages ueberhaupt Schichten? Ungeplante Wochen sind keine Luecke. */
  geplant: boolean;
  lage: "offen" | "geschlossen" | "feiertag" | "ohneZeiten";
  /** Sinnvoller Ausschnitt fuer die Anzeige; null, wenn es nur einen Notdienst oder nichts gibt. */
  achse: Spanne | null;
  stufen: Stufe[];
  luecken: Luecke[];
  kurz: string;
};

const mehrzahl = (n: number) => (n === 1 ? "1 Person fehlt" : `${n} Personen fehlen`);
const berufe = (q: string, wort: string) => q.split(",").map((x) => x.trim()).filter(Boolean).join(wort);

function lueckeAus(gap: Gap, basis: number): Luecke {
  const von = gap.start - basis, bis = gap.end - basis, fehlt = gap.need.rule.minCount - gap.have, q = gap.need.rule.qualification;
  const wer = q ? `${fehlt} ${berufe(q, " oder ")} ${fehlt === 1 ? "fehlt" : "fehlen"}` : mehrzahl(fehlt);
  return { von, bis, fehlt, vorhanden: gap.have, qualifikation: q, text: `${clock(von)} bis ${clock(bis)}: ${wer}` };
}

/** "ab 16:30", "bis 10:00", "12–14" oder leer, wenn der ganze Zeitraum gemeint ist. */
export function zeitKurz(s: Spanne, rahmen: Spanne): string {
  const vorn = s.von <= rahmen.von, hinten = s.bis >= rahmen.bis;
  if (vorn && hinten) return "";
  if (hinten) return "ab " + clock(s.von);
  if (vorn) return "bis " + clock(s.bis);
  const voll = s.von % 60 === 0 && s.bis % 60 === 0;
  return voll ? `${s.von / 60}–${s.bis / 60}` : `${clock(s.von)}–${clock(s.bis)}`;
}

const huelle = (spannen: Spanne[]): Spanne | null => (spannen.length ? { von: Math.min(...spannen.map((s) => s.von)), bis: Math.max(...spannen.map((s) => s.bis)) } : null);

function kurztext(tag: Omit<TagesBesetzung, "kurz">, oeffnung: Spanne[], bedarf: Spanne[]): string {
  if (!tag.geplant) return "nichts geplant";
  const rahmen = huelle([...oeffnung, ...bedarf]);
  if (tag.luecken.length && rahmen) {
    // Zuerst, wo gar niemand Passendes da ist, dann die laengste Luecke.
    const [erste, ...weitere] = [...tag.luecken].sort((a, b) => Number(a.vorhanden > 0) - Number(b.vorhanden > 0) || b.bis - b.von - (a.bis - a.von) || a.von - b.von);
    const wer = erste.qualifikation ? berufe(erste.qualifikation, "/") : "";
    const was = erste.vorhanden ? `nur ${erste.vorhanden}${wer && " " + wer}` : wer ? "ohne " + wer : "niemand";
    return [zeitKurz(erste, rahmen) || "ganztags", was, weitere.length ? `(+${weitere.length})` : ""].filter(Boolean).join(" ");
  }
  if (tag.lage === "feiertag") return "Feiertag";
  if (tag.lage === "geschlossen") return "geschlossen";
  if (tag.lage === "ohneZeiten") return "bis zu " + Math.max(0, ...tag.stufen.map((s) => s.anzahl)) + " da";
  const offen = tag.stufen.filter((s) => oeffnung.some((o) => s.von >= o.von && s.bis <= o.bis));
  const min = Math.min(...offen.map((s) => s.anzahl)), tiefste = offen.filter((s) => s.anzahl === min);
  const amStueck = tiefste.every((s, i) => !i || tiefste[i - 1].bis === s.von);
  const zeit = amStueck ? zeitKurz(huelle(tiefste)!, huelle(oeffnung)!) : "";
  return min ? ["min. " + min, zeit].filter(Boolean).join(" ") : `${zeit || (amStueck ? "ganztags" : "zeitweise")} niemand`;
}

/**
 * Besetzung eines Tages. shifts enthaelt nur wirksam eingeteilte Personen und
 * auch den Vortag, weil ein Notdienst in den Morgen hineinreicht.
 */
export function tagesBesetzung(date: string, opening: OpeningHours, holidays: Set<string>, needs: Need[], shifts: CheckShift[], qualifications: Map<string, string[]>, geplant: boolean): TagesBesetzung {
  const basis = Date.parse(date) / 60000;
  const amTag = (von: number, bis: number): Spanne => ({ von: Math.max(0, von - basis), bis: Math.min(TAG, bis - basis) });
  const feiertag = holidays.has(date);
  const oeffnung = feiertag ? [] : (opening[String(weekdayOf(date))] ?? []).map(([von, bis]) => ({ von: minuteOfDay(von), bis: minuteOfDay(bis) }));
  const eigene = geplant ? needs.filter((n) => n.date === date) : [];
  const bedarf = eigene.map((n) => ({ ...amTag(n.start, n.end), soll: n.rule.qualification ? null : n.rule.minCount }));
  const luecken = coverageGaps(eigene, shifts, qualifications).map((g) => lueckeAus(g, basis)).sort((a, b) => a.von - b.von || a.bis - b.bis);
  const da = shifts.map((s) => ({ ...amTag(s.start, s.end), userIds: s.userIds })).filter((s) => s.von < s.bis);

  const grenzen = [...new Set([0, TAG, ...[...oeffnung, ...bedarf, ...da, ...luecken].flatMap((s) => [s.von, Math.min(TAG, s.bis)])])].sort((a, b) => a - b);
  const stufen: Stufe[] = [];
  for (let i = 1; i < grenzen.length; i++) {
    const von = grenzen[i - 1], bis = grenzen[i], gilt = (s: Spanne) => s.von <= von && s.bis >= bis;
    const regeln = bedarf.filter(gilt), soll = regeln.flatMap((r) => r.soll ?? []);
    const stufe: Stufe = { von, bis, anzahl: new Set(da.filter(gilt).flatMap((s) => s.userIds)).size, soll: soll.length ? Math.max(...soll) : null, geregelt: regeln.length > 0, luecke: luecken.some(gilt) };
    const letzte = stufen[stufen.length - 1];
    // An Oeffnung und Schluss getrennt lassen: davor und danach gilt kein Mindestwert.
    const kante = oeffnung.some((o) => o.von === von || o.bis === von);
    if (letzte && !kante && letzte.anzahl === stufe.anzahl && letzte.soll === stufe.soll && letzte.geregelt === stufe.geregelt && letzte.luecke === stufe.luecke) letzte.bis = bis;
    else stufen.push(stufe);
  }
  const dienste = shifts.filter((s) => s.date === date && s.kind === "REGULAR").map((s) => amTag(s.start, s.end));
  const lage = feiertag ? "feiertag" : oeffnung.length ? "offen" : Object.values(opening).some((s) => s.length) ? "geschlossen" : "ohneZeiten";
  const tag = { date, geplant, lage, achse: huelle([...oeffnung, ...bedarf, ...dienste]), stufen, luecken } as const;
  return { ...tag, kurz: kurztext(tag, oeffnung, bedarf) };
}

/** Gemeinsamer Ausschnitt mehrerer Tage auf volle Stunden, damit die Kurven vergleichbar sind. */
export function gemeinsameAchse(tage: { achse: Spanne | null }[]): Spanne {
  const h = huelle(tage.flatMap((t) => t.achse ?? []));
  return h ? { von: Math.floor(h.von / 60) * 60, bis: Math.ceil(h.bis / 60) * 60 } : { von: 0, bis: TAG };
}

/** Hoechster Wert, den die Kurven zeigen muessen. */
export const hoechstwert = (tage: { stufen: Stufe[] }[]) => Math.max(1, ...tage.flatMap((t) => t.stufen.map((s) => Math.max(s.anzahl, s.soll ?? 0))));
