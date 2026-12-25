/**
 * Adressen in E-Mails und Benachrichtigungen. Der Teil hinter # nennt den
 * Eintrag, um den es geht; die Seite holt ihn ins Bild und umrahmt ihn
 * (components/layout/sprungmarke.tsx). Die Adressen stehen in E-Mails: nur
 * Kennungen und Zeitraeume, nie Namen oder Gruende.
 */
import { abwesenheitsPfad } from "./abwesenheit-zeitraum";
import { monatAm, monatText, planPfad, wocheText, type Woche } from "./plan-zeitraum";

type SchichtOrt = { id: string; schedule: Woche & { branchId: string | null } };

export const sprungziel = {
  /** Startseite: Anfrage zum Einspringen, eigene Schicht oder Antrag zu dieser Schicht, was davon zuerst kommt. */
  schicht: (id: string) => "/dashboard#schicht-" + id,
  antrag: (id: string) => "/dashboard#antrag-" + id,
  korrektur: (id: string) => "/dashboard#korrektur-" + id,
  stundenFreigabe: (id: string) => "/dashboard#stunden-" + id,
  eigeneStunden: (id: string) => "/time#stunden-" + id,
  einspringen: "/dashboard#einspringen",
  offeneSchichten: "/dashboard#offene-schichten",
  /** Wochenplan aus Sicht der Mitarbeitenden. */
  woche: (woche: Woche, datum?: string) => planPfad("employee", wocheText(woche), { tag: datum }),
  /** Planung des Standorts, in der die Schicht liegt. */
  planung: (s: SchichtOrt) => planPfad("flexible", wocheText(s.schedule), { standort: s.schedule.branchId ?? "ohne" }) + "#schicht-" + s.id,
  /** Kalender im Monat, in dem die Abwesenheit beginnt. Abgelehntes steht nur in der Liste. */
  abwesenheit: (x: { id: string; dateFrom: Date; status: string }) => abwesenheitsPfad(x.status === "DECLINED" ? "liste" : "monat", monatAm(x.dateFrom.toISOString().slice(0, 10))) + "#abwesenheit-" + x.id,
  meldung: (branchId: string, id: string, heute: string) => planPfad("month", monatText(monatAm(heute)), { standort: branchId }) + "#meldung-" + id,
  nachricht: (id: string) => "/portal/inbox?id=" + id,
};

/** Zu diesen Marken gehoert genau ein Eintrag; fehlt er, ist er erledigt oder geloescht. */
export const istEintrag = (marke: string) => /^(schicht|antrag|korrektur|stunden|abwesenheit|meldung)-./.test(marke);

const TEXTE: [string, string][] = [
  ["/dashboard#antrag-", "Antrag ansehen"], ["/dashboard#korrektur-", "Zeitkorrektur ansehen"], ["/dashboard#stunden-", "Meldung ansehen"],
  ["/dashboard#schicht-", "Schicht ansehen"], ["/dashboard#einspringen", "Anfragen ansehen"], ["/dashboard#offene-schichten", "Offene Schichten ansehen"],
  ["/dashboard", "Startseite öffnen"], ["/employees/absences", "In den Abwesenheiten ansehen"], ["/schedule/month", "Standortmeldung ansehen"], ["/schedule/", "Im Dienstplan ansehen"], ["/time", "In der Zeiterfassung ansehen"],
];
/** Beschriftung des Knopfs in der Nachricht; null, wenn die Nachricht selbst alles ist. */
export const linkText = (link: string | null) => TEXTE.find(([anfang]) => link?.startsWith(anfang))?.[1] ?? null;

const START = "/dashboard";

/** Anmeldeseite, die sich merkt, wohin es danach gehen soll. */
export const anmeldePfad = (ziel: string) => (ziel === "/" || ziel === START ? "/login" : "/login?ziel=" + encodeURIComponent(ziel));

/**
 * Seite nach der Anmeldung. Die Adresse kann jeder basteln, deshalb zaehlt nur
 * ein Pfad auf diesem Server. Die Marke hinter # behaelt der Browser beim
 * Umleiten von selbst.
 */
export function zielNachAnmeldung(suche: string, marke: string): string {
  const ziel = new URLSearchParams(suche).get("ziel") ?? START;
  const hier = "http://hier.invalid";
  let pfad = START;
  try {
    const url = new URL(ziel, hier);
    if (ziel.startsWith("/") && url.origin === hier && !url.pathname.startsWith("//") && !/^\/(api|login)(\/|$)/.test(url.pathname)) pfad = url.pathname + url.search;
  } catch { /* Unlesbares fuehrt auf die Startseite */ }
  return pfad + marke;
}
