/**
 * Schulferien laden und ausgeben. Quelle ist OpenHolidays (offene Daten, Lizenz
 * ODbL). Uebertragen werden nur Bundesland und Zeitraum, nichts ueber den
 * Betrieb. Faellt der Dienst aus, bleiben die zuletzt geladenen Termine stehen.
 */
import { berlinDate } from "./berlin";
import { db } from "./db";
import { BUNDESLAENDER, landName, leseFerien, type FerienAnzeige } from "./schulferien";

// Nur die Tests setzen eine andere Adresse.
const DIENST = process.env.SCHOOL_HOLIDAYS_API_URL || "https://openholidaysapi.org";
const MAX_BYTES = 1024 * 1024, WARTEN_MS = 8_000, FRISCH_MS = 6.5 * 24 * 60 * 60_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Bundesland der Feiertage; ausserhalb Deutschlands keines. */
export async function mainState(orgId: string): Promise<string | null> {
  const last = await db.holiday.findFirst({ where: { organizationId: orgId }, orderBy: { date: "desc" }, select: { country: true, state: true } });
  return last?.country === "DE" && landName(last.state) ? last.state : null;
}
/** Hauptland zuerst, dann die weiteren in fester Reihenfolge. */
async function selectedStates(orgId: string) {
  const [main, org] = await Promise.all([mainState(orgId), db.organization.findUniqueOrThrow({ where: { id: orgId }, select: { schoolStates: true, schoolAutoLoad: true } })]);
  return { main, auto: org.schoolAutoLoad, states: [...(main ? [main] : []), ...BUNDESLAENDER.map((b) => b.code).filter((c) => c !== main && org.schoolStates.includes(c))] };
}

/** Eine echte Antwort hat wenige Kilobyte. Mehr wird nicht erst in den Speicher geladen. */
async function kurzerText(res: Response): Promise<string> {
  const teile: Uint8Array[] = [];
  let bytes = 0;
  for await (const teil of res.body ?? []) {
    if ((bytes += teil.length) > MAX_BYTES) throw new Error("Antwort zu groß");
    teile.push(teil);
  }
  return Buffer.concat(teile).toString("utf8");
}

async function fetchState(state: string, from: string, to: string) {
  const query = new URLSearchParams({ countryIsoCode: "DE", subdivisionCode: "DE-" + state, languageIsoCode: "DE", validFrom: from, validTo: to });
  const res = await fetch(DIENST + "/SchoolHolidays?" + query, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(WARTEN_MS), redirect: "error" });
  if (!res.ok) throw new Error("Status " + res.status);
  const ferien = leseFerien(JSON.parse(await kurzerText(res)));
  // Kein Land hat drei Jahre lang keine Ferien: lieber die alten Termine behalten.
  if (!ferien.length) throw new Error("Keine Termine");
  return ferien;
}

/**
 * Dieses und die beiden naechsten Jahre neu laden. Aeltere Termine bleiben.
 * Ergebnis: Laender ohne Antwort, oder null, wenn nichts zu laden war.
 */
export async function loadSchoolHolidays(orgId: string): Promise<string[] | null> {
  const wanted = await selectedStates(orgId);
  // Geladene Termine abgewaehlter Laender verschwinden auch dann, wenn nichts zu laden ist.
  await db.calendarPeriod.deleteMany({ where: { organizationId: orgId, automatic: true, region: { notIn: wanted.states } } });
  if (!wanted.auto || !wanted.states.length) return null;
  const year = Number(berlinDate().slice(0, 4)), from = year + "-01-01", to = year + 2 + "-12-31";
  const answers = await Promise.allSettled(wanted.states.map((s) => fetchState(s, from, to)));
  const failed = wanted.states.filter((_, i) => answers[i].status === "rejected");
  answers.forEach((r, i) => { if (r.status === "rejected") console.error("Schulferien " + wanted.states[i] + " nicht geladen:", r.reason instanceof Error ? r.reason.message : r.reason); });
  await db.$transaction(async (tx) => {
    // Sperrt die Zeile, damit zwei Durchlaeufe nichts doppelt anlegen. Zwischenzeitlich abgewaehlte Laender bleiben weg.
    const org = await tx.organization.update({ where: { id: orgId }, data: failed.length ? { schoolFailedAt: new Date() } : { schoolLoadedAt: new Date(), schoolFailedAt: null } });
    for (const [i, answer] of answers.entries()) {
      const region = wanted.states[i];
      if (answer.status === "rejected" || (region !== wanted.main && !org.schoolStates.includes(region))) continue;
      const scope = { organizationId: orgId, kind: "SCHOOL_HOLIDAY" as const, region };
      await tx.calendarPeriod.deleteMany({ where: { ...scope, automatic: true, dateTo: { gte: new Date(from) } } });
      const own = new Set((await tx.calendarPeriod.findMany({ where: scope })).map((p) => iso(p.dateFrom) + iso(p.dateTo)));
      await tx.calendarPeriod.createMany({ data: answer.value.filter((f) => !own.has(f.from + f.to)).map((f) => ({ ...scope, automatic: true, name: f.name, dateFrom: new Date(f.from), dateTo: new Date(f.to) })) });
    }
  });
  return failed;
}

/** Beim Start und taeglich: nur Betriebe, deren Termine aelter als eine Woche sind. */
export async function refreshSchoolHolidays() {
  const old = new Date(Date.now() - FRISCH_MS);
  const due = await db.organization.findMany({ where: { deletedAt: null, schoolAutoLoad: true, OR: [{ schoolLoadedAt: null }, { schoolLoadedAt: { lt: old } }, { schoolFailedAt: { not: null } }] }, select: { id: true } });
  for (const org of due) await loadSchoolHolidays(org.id);
}

/** Ferien der gewaehlten Laender in einem Zeitraum. */
export async function schoolHolidays(orgId: string, from: string, to: string): Promise<FerienAnzeige> {
  const [{ states }, rows] = await Promise.all([
    selectedStates(orgId),
    db.calendarPeriod.findMany({ where: { organizationId: orgId, kind: "SCHOOL_HOLIDAY", dateFrom: { lte: new Date(to) }, dateTo: { gte: new Date(from) } }, orderBy: { dateFrom: "asc" } }),
  ]);
  const ferien = rows.filter((p) => p.region === null || states.includes(p.region)).map((p) => ({ id: p.id, region: p.region, name: p.name, from: iso(p.dateFrom), to: iso(p.dateTo) }));
  return {
    laender: [...states.map((code) => ({ code, name: landName(code)! })), ...(ferien.some((f) => f.region === null) ? [{ code: null, name: "Ohne Bundesland" }] : [])],
    ferien,
  };
}
