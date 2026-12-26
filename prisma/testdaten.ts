/**
 * Mehr Testdaten fuer die erfundene Beispielapotheke (seed.ts): weitere
 * Personen, Dienstplaene, Urlaub, Antraege, Arbeitszeiten und Nachrichten.
 *
 * Ergaenzt nur: Vorhandene Eintraege werden weder geaendert noch geloescht,
 * nur leere Felder (Handynummer, Beginn des Stundenkontos) ausgefuellt. Wo es
 * schon einen Wochenplan gibt, kommen hoechstens in den naechsten Tagen einzelne
 * Schichten zum Ausprobieren der Ersatzsuche dazu. Laeuft je Datenbank einmal, ein
 * zweiter Aufruf aendert nichts. Alle Nachrichten gelten als zugestellt, es
 * geht also weder E-Mail noch Push hinaus.
 *
 * Laeuft nur mit einer Datenbank auf diesem Rechner, in der die
 * Beispielapotheke steht. Ohne --einspielen zeigt der Befehl nur, was dazukaeme.
 */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import { PrismaClient, type AbsenceStatus, type OrgRole, type Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";
import { BRANCH_RIGHTS, STAFF_RIGHTS } from "../src/lib/access-shared";
import { addDate, berlinDate, creditedMinutes, isoWeek, minuteOfDay, recordMinutes, weekDate, weekdayOf } from "../src/lib/berlin";
import { contractAt, contractInclude, contractsOf, dailyTarget, vacationDays } from "../src/lib/balance";
import { clock, satisfies, type OpeningHours } from "../src/lib/checks";
import { computeHolidays } from "../src/lib/holidays";
import { shiftText } from "../src/lib/planning";
import { sprungziel } from "../src/lib/sprungziele";
import { snapshot } from "../src/lib/time-service";

const MERKER = "testdaten", MERKER_NACHTRAG = "testdaten-nachtrag";
const WOCHEN_ZURUECK = 8, WOCHEN_VEROEFFENTLICHT = 5, WOCHEN_VORAUS = 8;

/** Fuer vorhandene Plaene: So weit voraus kommen einzelne Schichten dazu. */
const TAGE_ZUSATZ = 10;
/** Mehr Plus oder Minus wirkt bei erfundenen Konten wie ein Fehler. */
const KONTO_GRENZE = 25 * 60;

/** Die acht Personen aus seed.ts. */
const BEISPIEL = ["ina", "tom", "lea", "max", "eva", "jan", "mia", "ben"].map((n) => n + "@example.org");

/** Rufnummern aus den Bereichen, die die Bundesnetzagentur fuer Film und Fernsehen freihaelt: sie gehoeren niemandem. */
const handy = (n: number) => "0171 39200" + String(n).padStart(2, "0");
const NEUE: { vorname: string; nachname: string; beruf: string; stunden: number; tage: number[]; art: string; rolle?: OrgRole; mobil?: string; telefon?: string; uebertrag?: number }[] = [
  { vorname: "Clara", nachname: "Vorlage", beruf: "Apotheker", stunden: 40, tage: [1, 2, 3, 4, 5], art: "Vollzeit", rolle: "MANAGER", mobil: handy(1), uebertrag: 4 },
  { vorname: "Nils", nachname: "Entwurf", beruf: "Apotheker", stunden: 20, tage: [1, 4, 6], art: "Teilzeit", mobil: handy(2) },
  { vorname: "Paul", nachname: "Attrappe", beruf: "PTA", stunden: 40, tage: [1, 2, 3, 4, 5], art: "Vollzeit", mobil: handy(3), uebertrag: 2 },
  { vorname: "Hanna", nachname: "Exempel", beruf: "PTA", stunden: 24, tage: [2, 3, 5, 6], art: "Teilzeit", telefon: "040 66969104" },
  { vorname: "Sofia", nachname: "Schablone", beruf: "PTA", stunden: 30, tage: [1, 2, 4, 5], art: "Teilzeit", mobil: handy(5), uebertrag: 3 },
  { vorname: "Finn", nachname: "Modell", beruf: "Auszubildende", stunden: 32, tage: [1, 2, 3, 5], art: "Vollzeit", mobil: handy(6) },
  { vorname: "Kurt", nachname: "Kulisse", beruf: "Bote", stunden: 10, tage: [1, 3, 5], art: "Minijob", mobil: handy(7) },
];
/** Mitgebrachte Minuten auf dem Stundenkonto der neuen Personen. */
const ANFANGSSTAND: Record<string, number> = { "clara@example.org": 240, "nils@example.org": -90, "paul@example.org": 480, "sofia@example.org": 135, "finn@example.org": -45 };
const adresse = (vorname: string) => vorname.toLowerCase() + "@example.org";

const BEREICHE: Record<string, { title: string; color: string }> = {
  Apotheker: { title: "Handverkauf", color: "#3b82f6" }, PTA: { title: "Handverkauf", color: "#3b82f6" }, Auszubildende: { title: "Handverkauf", color: "#3b82f6" },
  Rezeptur: { title: "Rezeptur", color: "#a855f7" }, PKA: { title: "Warenwirtschaft", color: "#22c55e" }, Bote: { title: "Botendienst", color: "#f97316" },
};

type Person = { userId: string; memberId: string; name: string; vorname: string; email: string; beruf: string; quals: string[]; stunden: number; tage: number[]; leitung: boolean; neu: boolean };
type Schicht = { id: string; scheduleId: string; date: string; year: number; weekNumber: number; rel: number; isPublic: boolean; from: string; to: string; beruf: string; platz: number; pause: number; credit: number | null; nacht: boolean; divisionId: string | null; title: string | null; wer: { userId: string; stepsIn?: boolean; offen?: boolean }[] };
type Zeitraum = { userId: string; from: string; to: string; status: AbsenceStatus; categoryId: string };
type Fehlzeit = { id: string; userId: string; categoryId: string; from: string; to: string; status: AbsenceStatus; note: string | null; createdAt: Date };

const urlaubstage = (p: { art: string }) => p.art === "Minijob" ? 18 : 30;
/** Immer dieselbe Zufallsfolge, damit Tests und Bilder wiederholbar sind. */
function zufall(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const tag = (d: string) => new Date(d + "T00:00:00Z");
const iso = (d: Date) => d.toISOString().slice(0, 10);
const viertel = (minuten: number) => Math.round(minuten / 15) * 15;

/** Bricht ab, wenn das nicht die Beispielapotheke auf diesem Rechner ist. */
export function pruefeAdresse(url: string | undefined) {
  let host = "";
  try { host = new URL(url ?? "").hostname; } catch { /* leer oder unlesbar */ }
  if (!["127.0.0.1", "localhost", "[::1]"].includes(host)) throw new Error("Testdaten gibt es nur für eine Datenbank auf diesem Rechner. DATABASE_URL zeigt woandershin oder fehlt.");
}
async function beispielbetrieb(db: PrismaClient) {
  const orgs = await db.organization.findMany({ select: { id: true, name: true, members: { select: { role: true, user: { select: { email: true } } } } } });
  const adressen = new Set(orgs[0]?.members.map((m) => m.user.email));
  const inhaberin = orgs[0]?.members.some((m) => m.role === "OWNER" && m.user.email === BEISPIEL[0]);
  if (orgs.length !== 1 || !inhaberin || BEISPIEL.filter((e) => adressen.has(e)).length < 6) throw new Error("Das ist nicht die erfundene Beispielapotheke. Testdaten werden hier nicht eingespielt.");
  return orgs[0];
}

type Woche = { rel: number; montag: string; year: number; weekNumber: number; scheduleId: string; isPublic: boolean; vorhanden: boolean; freigeben: boolean };
/**
 * Leere Plaene bis zur laufenden Woche werden beim Fuellen auch veroeffentlicht,
 * sonst zaehlten ihre Schichten nicht, wenn das Konto nach dem Dienstplan rechnet.
 * Plaene mit einer Notiz bleiben im Entwurf, sonst saehen alle die Notiz.
 */
const freigeben = (plan: { isPublic: boolean; _count: { briefings: number } } | undefined, rel: number) => !!plan && !plan.isPublic && !plan._count.briefings && rel <= 0;
const freigabeText = (wochen: Woche[]) => {
  const kw = wochen.filter((w) => w.freigeben).map((w) => w.weekNumber);
  return kw.length ? [`${kw.length === 1 ? "Dieser leere Wochenplan wird" : "Diese leeren Wochenpläne werden"} dabei auch veröffentlicht, ohne Nachricht an jemanden: KW ${kw.join(", ")}`] : [];
};
/** Vor dem Eintragen der Schichten aufrufen: Nur was dann noch leer ist, wird veroeffentlicht. */
const veroeffentlichen = (tx: Prisma.TransactionClient, wochen: Woche[]) => tx.schedule.updateMany({ where: { id: { in: wochen.filter((w) => w.freigeben).map((w) => w.scheduleId) }, shifts: { none: { deletedAt: null } }, briefings: { none: {} } }, data: { isPublic: true } });
type Helfer = { id: (art: string) => string; rnd: () => number };
const pauseFuer = (n: number) => (n > 540 ? 45 : n > 360 ? 30 : 0);

/** Besetzt ganze Wochen nach Vertragszeit, abwechselnd frueh und spaet. */
function planer({ offen, zu, einplanbar, inhaberin, frei, bereich, id, rnd }: Helfer & { offen: OpeningHours; zu: Set<string>; einplanbar: Person[]; inhaberin: string; frei: (p: Person, d: string) => boolean; bereich: (schluessel: string) => string | null }) {
  const spanne = (d: string) => { const z = offen[String(weekdayOf(d))] ?? []; return zu.has(d) || !z.length ? null : { von: Math.min(...z.map((x) => minuteOfDay(x[0]))), bis: Math.max(...z.map((x) => minuteOfDay(x[1]))) }; };
  const netto = (p: Person, d: string) => {
    const s = spanne(d)!, kurz = (x: number) => { const z = offen[String(x)]?.[0]; return z ? minuteOfDay(z[1]) - minuteOfDay(z[0]) <= 360 : false; };
    if (kurz(weekdayOf(d))) return s.bis - s.von;
    const kurze = p.tage.filter(kurz), lange = p.tage.filter((x) => !kurz(x) && offen[String(x)]?.length);
    const rest = p.stunden * 60 - kurze.reduce((sum, x) => sum + minuteOfDay(offen[String(x)][0][1]) - minuteOfDay(offen[String(x)][0][0]), 0);
    return Math.min(viertel(rest / Math.max(1, lange.length)), 600);
  };

  function wochenFuellen(wochen: Woche[]) {
    // Notdienst alle zwei Wochen: dafuer entfallen der Tagdienst davor und danach.
    const approbierte = einplanbar.filter((p) => satisfies("Apotheker", p.quals) && p.userId !== inhaberin);
    const notdienstfrei = new Set<string>(), schichten: Schicht[] = [];
    for (const [i, w] of wochen.filter((x) => x.weekNumber % 2 === 0).entries()) {
      const d = addDate(w.montag, (w.weekNumber * 3) % 7), danach = addDate(d, 1);
      const genug = (x: string) => !spanne(x) || einplanbar.filter((p) => satisfies("Apotheker", p.quals) && p.tage.includes(weekdayOf(x)) && frei(p, x)).length >= 2;
      const p = approbierte.map((_, k) => approbierte[(i + k) % approbierte.length]).find((x) => frei(x, d) && frei(x, danach));
      if (!p || !genug(d) || !genug(danach)) continue;
      const s = spanne(d), minuten = [d, danach].reduce((sum, x) => sum + (spanne(x) && p.tage.includes(weekdayOf(x)) ? netto(p, x) : 0), 0);
      schichten.push({ id: id("schicht"), scheduleId: w.scheduleId, date: d, year: w.year, weekNumber: w.weekNumber, rel: w.rel, isPublic: w.isPublic, from: s ? clock(s.bis) : "08:30", to: "08:30", beruf: "Apotheker", platz: 1, pause: 0, credit: minuten || 480, nacht: true, divisionId: null, title: "Notdienst", wer: [{ userId: p.userId }] });
      notdienstfrei.add(p.userId + d).add(p.userId + danach);
    }

    for (const w of wochen) for (let t = 0; t < 7; t++) {
      const d = addDate(w.montag, t), s = spanne(d);
      if (!s) continue;
      const da = einplanbar.filter((p) => p.tage.includes(t + 1) && frei(p, d) && !notdienstfrei.has(p.userId + d));
      const gruppen = new Map<string, Schicht>();
      for (const beruf of [...new Set(da.map((p) => p.beruf))]) {
        const team = da.filter((p) => p.beruf === beruf);
        for (const [i, p] of team.entries()) {
          const laenge = s.bis - s.von;
          let n = netto(p, d);
          // Allein im Beruf: Der Apotheker deckt den ganzen Tag ab, soweit zehn Stunden reichen.
          if (beruf === "Apotheker" && team.length === 1) n = Math.min(laenge > 540 ? laenge - 45 : laenge, 600);
          const brutto = Math.min(n + pauseFuer(n), laenge), frueh = beruf !== "Bote" && (i + w.weekNumber + t) % 2 === 0;
          const von = frueh ? s.von : s.bis - brutto, rezeptur = beruf === "PTA" && i === 2 && t % 2 === 1;
          const divisionId = bereich(rezeptur ? "Rezeptur" : beruf), key = [beruf, von, brutto, divisionId].join("|");
          let g = gruppen.get(key);
          if (!g) {
            g = { id: id("schicht"), scheduleId: w.scheduleId, date: d, year: w.year, weekNumber: w.weekNumber, rel: w.rel, isPublic: w.isPublic, from: clock(von), to: clock(von + brutto), beruf, platz: 0, pause: pauseFuer(n), credit: null, nacht: false, divisionId, title: divisionId ? null : beruf === "Bote" ? "Botendienst" : null, wer: [] };
            gruppen.set(key, g);
          }
          g.platz++;
          // Kommende Entwuerfe sind erst zum Teil besetzt.
          if (w.isPublic || w.rel <= 0 || rnd() > 0.3) g.wer.push({ userId: p.userId });
        }
      }
      schichten.push(...gruppen.values());
    }
    return { schichten, notdienstfrei };
  }
  return { spanne, wochenFuellen };
}

/** Erfasste Zeiten zu vergangenen Schichten, mal etwas kuerzer, mal etwas laenger als geplant. */
function arbeitszeiten(schichten: Schicht[], { heute, organizationId, branchId, gestempelt, abwesend, id, rnd }: Helfer & { heute: string; organizationId: string; branchId: string; gestempelt: Set<string>; abwesend: (userId: string, d: string) => boolean }) {
  const zeiten: Prisma.TimeRecordCreateManyInput[] = [];
  for (const s of schichten) if (s.date < heute) for (const b of s.wer) {
    if (gestempelt.has(b.userId + s.date) || abwesend(b.userId, s.date) || rnd() < 0.01) continue;
    const basis = { id: id("zeit"), organizationId, branchId, userId: b.userId, date: tag(s.date), createdAt: tag(addDate(s.date, 1)), updatedAt: tag(addDate(s.date, 1)) };
    if (s.nacht) { zeiten.push({ ...basis, type: "MANUAL_DURATION", durationHours: Math.floor(s.credit! / 60), durationMinutes: s.credit! % 60, comment: "Notdienst" }); continue; }
    const spaeter = rnd() < 0.12 ? 20 + Math.floor(rnd() * 40) : Math.floor(rnd() * 14) - 5;
    zeiten.push({ ...basis, type: "MANUAL", timeFrom: clock(minuteOfDay(s.from) - 5 + Math.floor(rnd() * 11)), timeTo: clock(minuteOfDay(s.to) + spaeter), breakSeconds: s.pause * 60 });
  }
  return zeiten;
}

const schichtDaten = (s: Schicht): Prisma.ShiftCreateManyInput => ({ id: s.id, scheduleId: s.scheduleId, divisionId: s.divisionId, requiredQualifications: [s.beruf], dayOfWeek: weekdayOf(s.date), shiftFrom: s.from, shiftTo: s.to, kind: s.nacht ? "NIGHT_DUTY" : "REGULAR", creditMinutes: s.credit, maxEmployees: s.platz, pauseOption: "PER_SHIFT", pauseValue: s.pause, title: s.title });

/**
 * Beginn des Stundenkontos: moeglichst frueh, aber so, dass der Stand glaubwuerdig
 * bleibt. In Wochen ohne Eintraege liefe sonst nur das Soll auf.
 */
function kontoBeginn(beginn: string, heute: string, minuten: number, soll: (d: string) => number, geleistet: (d: string) => number) {
  let stand = minuten, wahl = { start: heute, stand: minuten };
  for (let d = addDate(heute, -1); d >= beginn; d = addDate(d, -1)) {
    stand += geleistet(d) - soll(d);
    // Muss das Konto spaeter beginnen, dann mit deutlichem Abstand zur Grenze.
    if (Math.abs(stand) <= (d === beginn ? KONTO_GRENZE : KONTO_GRENZE / 2)) wahl = { start: d, stand };
  }
  return { start: wahl.start, stand: Math.round(wahl.stand) };
}
/** Was je Person und Tag auf das Konto zaehlt: der veroeffentlichte Plan oder die erfassten Zeiten. */
function leistung(planZaehlt: boolean, schichten: Schicht[], zeiten: Prisma.TimeRecordCreateManyInput[], abwesend: (userId: string, d: string) => boolean) {
  const summe = new Map<string, number>(), plus = (userId: string, d: string, minuten: number) => { summe.set(userId + d, (summe.get(userId + d) ?? 0) + minuten); };
  if (planZaehlt) for (const x of schichten) for (const b of x.isPublic ? x.wer : []) { if (!abwesend(b.userId, x.date)) plus(b.userId, x.date, creditedMinutes({ shiftFrom: x.from, shiftTo: x.to, pauseOption: "PER_SHIFT", pauseValue: x.pause, creditMinutes: x.credit })); }
  else for (const z of zeiten) plus(z.userId, iso(z.date as Date), recordMinutes({ type: z.type, timeFrom: z.timeFrom ?? null, timeTo: z.timeTo ?? null, durationHours: z.durationHours ?? null, durationMinutes: z.durationMinutes ?? null, breakSeconds: z.breakSeconds, startedAt: z.startedAt, endedAt: z.endedAt }));
  return { plus, am: (userId: string, d: string) => summe.get(userId + d) ?? 0 };
}
const datum = (d: string) => d.split("-").reverse().join(".");
const stundenText = (m: number) => (m < 0 ? "−" : "+") + (Math.abs(m) / 60).toLocaleString("de-DE", { maximumFractionDigits: 1 }) + " Std.";
const zahl = (n: number, ein: string, viele: string) => `${n} ${n === 1 ? ein : viele}`;

/**
 * Nachtrag fuer Datenbanken, in denen die Testdaten schon stehen: Die erste
 * Fassung liess auch Wochenplaene ohne eine einzige Schicht aus, das Soll lief
 * dort trotzdem weiter. Fuellt diese Wochen bis heute; was danach noch
 * unglaubwuerdig waere, loest ein spaeterer Beginn des Kontos.
 */
async function nachtrag(db: PrismaClient, organizationId: string, eingespielt: string, schreiben: boolean, heute: string): Promise<{ neu: boolean; bericht: string[] }> {
  const fertig = { neu: false, bericht: [`Die Testdaten sind schon eingespielt (${eingespielt}). Es wurde nichts geändert.`] };
  const damals = /(\d\d)\.(\d\d)\.(\d{4})/.exec(eingespielt);
  if (!damals || await db.serverSetting.findUnique({ where: { key: MERKER_NACHTRAG } })) return fertig;
  const tagDamals = `${damals[3]}-${damals[2]}-${damals[1]}`, beginn = addDate(tagDamals, 1 - weekdayOf(tagDamals) - 7 * WOCHEN_ZURUECK);
  const rnd = zufall(20261227), jetzt = new Date(), jahr = Number(heute.slice(0, 4)), gestern = addDate(heute, -1);
  let nummer = 0;
  const id = (art: string) => `testdaten-nachtrag-${art}-${++nummer}`;

  const adressen = [...BEISPIEL, ...NEUE.map((p) => adresse(p.vorname))];
  const [branch, bereiche, feiertage, einstellung, alleMitglieder] = await Promise.all([
    db.branch.findFirst({ where: { organizationId, isActive: true }, orderBy: { createdAt: "asc" } }),
    db.division.findMany({ where: { organizationId, isSystem: false, deletedAt: null } }),
    db.holiday.findMany({ where: { organizationId }, select: { date: true } }),
    db.timeSettings.findUnique({ where: { organizationId }, select: { balanceSource: true } }),
    db.organizationMember.findMany({ where: { organizationId, isActive: true, user: { email: { in: adressen } } }, include: { user: true, ...contractInclude } }),
  ]);
  if (!branch) return fertig;
  // Wer schon vor den Testdaten unter einer der neuen Adressen da war, gehoert nicht dazu.
  const mitglieder = alleMitglieder.filter((m) => BEISPIEL.includes(m.user.email) || m.userId.startsWith("testdaten-")).sort((a, b) => adressen.indexOf(a.user.email) - adressen.indexOf(b.user.email));
  const alle = mitglieder.map((m) => m.userId), inhaberin = mitglieder.find((m) => m.user.email === BEISPIEL[0])!.userId;
  const [buchungen, fehlt, zeitenAlt, angaben, plaene, stunden] = await Promise.all([
    db.booking.findMany({ where: { userId: { in: alle }, shift: { deletedAt: null, schedule: { deletedAt: null, organizationId } } }, include: { shift: { include: { schedule: true } } } }),
    db.absence.findMany({ where: { userId: { in: alle }, status: "APPROVED", category: { organizationId } }, include: { category: true } }),
    db.timeRecord.findMany({ where: { organizationId, userId: { in: alle } } }),
    db.availability.findMany({ where: { userId: { in: alle }, date: { lte: tag(heute) } } }),
    db.schedule.findMany({ where: { organizationId, branchId: branch.id, deletedAt: null }, include: { _count: { select: { briefings: true, shifts: { where: { deletedAt: null } } } } } }),
    db.balanceEntry.findMany({ where: { organizationId, userId: { in: alle }, status: "APPROVED" } }),
  ]);
  const zu = new Set([...feiertage.map((h) => iso(h.date)), ...[jahr - 1, jahr, jahr + 1].flatMap((y) => computeHolidays("DE", null, y).map((h) => h.date))]);
  const am = (b: (typeof buchungen)[number]) => weekDate(b.shift.schedule.year, b.shift.schedule.weekNumber, b.shift.dayOfWeek);
  const belegt = new Set(buchungen.flatMap((b) => [b.userId + am(b), ...(b.shift.shiftTo <= b.shift.shiftFrom ? [b.userId + addDate(am(b), 1)] : [])]));
  const eingetragen = new Set(angaben.map((v) => v.userId + iso(v.date))), gestempelt = new Set(zeitenAlt.map((z) => z.userId + iso(z.date)));
  const abwesenheiten = new Map(alle.map((userId) => [userId, fehlt.filter((x) => x.userId === userId).map((x) => ({ from: iso(x.dateFrom), to: iso(x.dateTo), usesBalance: x.category.usesBalance, isVacation: x.category.isVacation, approved: true }))]));
  const abwesend = (userId: string, d: string) => abwesenheiten.get(userId)!.some((x) => x.from <= d && x.to >= d);
  const einplanbar: Person[] = mitglieder.map((m) => {
    const vertrag = contractAt(contractsOf(m), gestern);
    return { userId: m.userId, memberId: m.id, name: m.user.firstName + " " + m.user.lastName, vorname: m.user.firstName, email: m.user.email, beruf: m.position ?? m.qualifications[0] ?? "PTA", quals: m.qualifications, stunden: vertrag.hoursPerWeek, tage: vertrag.workDays, leitung: m.role !== "EMPLOYEE", neu: false };
  }).filter((p) => p.quals.length && (!branch.positions.length || branch.positions.includes(p.beruf)));

  const wochen: Woche[] = [];
  for (let montag = beginn; montag <= heute; montag = addDate(montag, 7)) {
    const w = isoWeek(montag), plan = plaene.find((x) => x.year === w.year && x.weekNumber === w.weekNumber);
    if (!plan || plan._count.shifts) continue;
    const rel = Math.round((Date.parse(montag) - Date.parse(addDate(heute, 1 - weekdayOf(heute)))) / (7 * 86_400_000)), frisch = freigeben(plan, rel);
    wochen.push({ rel, montag, ...w, scheduleId: plan.id, isPublic: plan.isPublic || frisch, vorhanden: true, freigeben: frisch });
  }
  const frei = (p: Person, d: string) => !abwesend(p.userId, d) && !belegt.has(p.userId + d) && !eingetragen.has(p.userId + d);
  const bereich = (schluessel: string) => bereiche.find((b) => b.title === BEREICHE[schluessel]?.title)?.id ?? null;
  const { schichten } = planer({ offen: branch.openingHours as OpeningHours, zu, einplanbar, inhaberin, frei, bereich, id, rnd }).wochenFuellen(wochen);
  const zeiten = arbeitszeiten(schichten, { heute, organizationId, branchId: branch.id, gestempelt, abwesend, id, rnd });

  // Konten: nur solche, deren Beginn und Anfangsstand noch so sind, wie die Testdaten sie gesetzt haben.
  const geleistet = leistung(einstellung?.balanceSource === "PLANNED", schichten, [...zeitenAlt, ...zeiten], abwesend);
  if (einstellung?.balanceSource === "PLANNED") {
    for (const b of buchungen) if (b.shift.schedule.isPublic && !abwesend(b.userId, am(b))) geleistet.plus(b.userId, am(b), creditedMinutes(b.shift));
    for (const e of stunden) geleistet.plus(e.userId, iso(e.date), e.minutes);
  }
  const konten = mitglieder.filter((m) => m.balanceStart && iso(m.balanceStart) === beginn && m.balanceStartMinutes === (ANFANGSSTAND[m.user.email] ?? 0)).map((m) => {
    const vertraege = contractsOf(m), weg = abwesenheiten.get(m.userId)!;
    return { memberId: m.id, name: m.user.firstName + " " + m.user.lastName, ...kontoBeginn(beginn, heute, m.balanceStartMinutes, (d) => dailyTarget(vertraege, weg, zu, d), (d) => geleistet.am(m.userId, d)) };
  });
  const spaeter = konten.filter((k) => k.start !== beginn);
  if (!schichten.length && !spaeter.length) return fertig;

  const staende = konten.map((k) => k.stand).sort((a, b) => a - b), einteilungen = schichten.reduce((sum, x) => sum + x.wer.length, 0);
  const bericht = [
    wochen.length ? `${zahl(schichten.length, "Schicht", "Schichten")} mit ${einteilungen} Einteilungen und ${zeiten.length} Arbeitszeiten in leeren Wochenplänen: KW ${wochen.map((w) => w.weekNumber).join(", ")}` : "Keine leeren Wochenpläne",
    ...freigabeText(wochen),
    ...(staende.length ? [`${zahl(staende.length, "Stundenkonto steht", "Stundenkonten stehen")} danach zwischen ${stundenText(staende[0])} und ${stundenText(staende[staende.length - 1])}`] : []),
    ...spaeter.map((k) => `Stundenkonto von ${k.name} beginnt erst am ${datum(k.start)}, vorher fehlen Einträge`),
  ];
  if (!schreiben) return { neu: true, bericht };
  await db.$transaction(async (tx) => {
    await tx.serverSetting.create({ data: { key: MERKER_NACHTRAG, value: "am " + datum(heute) } });
    await veroeffentlichen(tx, wochen);
    await tx.shift.createMany({ data: schichten.map(schichtDaten) });
    await tx.booking.createMany({ data: schichten.flatMap((x) => x.wer.map((b) => ({ id: id("einteilung"), shiftId: x.id, userId: b.userId, bookedBy: inhaberin, confirmedAt: jetzt }))) });
    await tx.timeRecord.createMany({ data: zeiten });
    for (const k of spaeter) await tx.organizationMember.update({ where: { id: k.memberId }, data: { balanceStart: tag(k.start) } });
    await tx.auditEntry.create({ data: { organizationId, actor: "Testdaten", action: `Erfundene Testdaten ergänzt (${zahl(wochen.length, "leere Woche", "leere Wochen")}, davon ${wochen.filter((w) => w.freigeben).length} veröffentlicht, ${spaeter.length} Stundenkonten mit späterem Beginn)` } });
  }, { timeout: 120_000, maxWait: 20_000 });
  return { neu: true, bericht };
}

export async function testdaten(db: PrismaClient, { schreiben, passwort, heute = berlinDate() }: { schreiben: boolean; passwort: string; heute?: string }): Promise<{ neu: boolean; bericht: string[] }> {
  const org = await beispielbetrieb(db), organizationId = org.id;
  const merker = await db.serverSetting.findUnique({ where: { key: MERKER } });
  if (merker) return nachtrag(db, organizationId, merker.value, schreiben, heute);

  const rnd = zufall(20261226), jetzt = new Date(), jahr = Number(heute.slice(0, 4));
  let nummer = 0;
  const id = (art: string) => `testdaten-${art}-${++nummer}`;
  const vor = (tage: number, stunden = 0) => new Date(jetzt.getTime() - (tage * 24 + stunden) * 3_600_000);
  const bericht: string[] = [];

  // --- Bestand -------------------------------------------------------------
  const [branch, bereiche, kategorien, feiertage, mitglieder, vorhandeneKonten, einstellung] = await Promise.all([
    db.branch.findFirst({ where: { organizationId, isActive: true }, orderBy: { createdAt: "asc" } }),
    db.division.findMany({ where: { organizationId, isSystem: false, deletedAt: null } }),
    db.absenceCategory.findMany({ where: { organizationId } }),
    db.holiday.findMany({ where: { organizationId }, select: { date: true } }),
    db.organizationMember.findMany({ where: { organizationId, user: { email: { in: BEISPIEL } } }, include: { user: true, vacationYears: true, ...contractInclude } }),
    db.user.findMany({ where: { email: { in: NEUE.map((p) => adresse(p.vorname)) } }, select: { email: true } }),
    db.timeSettings.findUnique({ where: { organizationId }, select: { balanceSource: true } }),
  ]);
  if (!branch) throw new Error("Es gibt keinen aktiven Standort.");
  const zu = new Set([...feiertage.map((h) => iso(h.date)), ...[jahr - 1, jahr, jahr + 1].flatMap((y) => computeHolidays("DE", null, y).map((h) => h.date))]);
  const inhaberin = mitglieder.find((m) => m.user.email === BEISPIEL[0])!.userId;
  const vergeben = new Set(vorhandeneKonten.map((u) => u.email));

  // --- Personen ------------------------------------------------------------
  const montag0 = addDate(heute, 1 - weekdayOf(heute)), beginn = addDate(montag0, -7 * WOCHEN_ZURUECK);
  const neue = NEUE.filter((p) => !vergeben.has(adresse(p.vorname))).map((p) => ({ ...p, userId: id("person"), memberId: id("mitglied") }));
  const personen: Person[] = [
    ...mitglieder.filter((m) => m.isActive).sort((a, b) => BEISPIEL.indexOf(a.user.email) - BEISPIEL.indexOf(b.user.email)).map((m) => ({
      userId: m.userId, memberId: m.id, name: m.user.firstName + " " + m.user.lastName, vorname: m.user.firstName, email: m.user.email, beruf: m.position ?? m.qualifications[0] ?? "PTA", quals: m.qualifications,
      stunden: m.contracts.at(-1)?.hoursPerWeek ?? m.targetHoursPerWeek, tage: m.contracts.at(-1)?.workDays ?? m.workDays, leitung: m.role !== "EMPLOYEE", neu: false,
    })),
    ...neue.map((p) => ({ userId: p.userId, memberId: p.memberId, name: p.vorname + " " + p.nachname, vorname: p.vorname, email: adresse(p.vorname), beruf: p.beruf, quals: [p.beruf], stunden: p.stunden, tage: p.tage, leitung: !!p.rolle, neu: true })),
  ];
  const einplanbar = personen.filter((p) => p.quals.length && (!branch.positions.length || branch.positions.includes(p.beruf)));
  const alle = personen.map((p) => p.userId);
  const nach = (vorname: string) => personen.find((p) => p.email === adresse(vorname));
  const leitung2 = nach("clara");

  const [alteBuchungen, alteFehlzeiten, alteZeiten, alteVerfuegbarkeit, plaene, konten] = await Promise.all([
    db.booking.findMany({ where: { userId: { in: alle }, shift: { deletedAt: null, schedule: { deletedAt: null, organizationId } } }, include: { shift: { include: { schedule: true } } } }),
    db.absence.findMany({ where: { userId: { in: alle }, status: { not: "DECLINED" } } }),
    db.timeRecord.findMany({ where: { userId: { in: alle } }, select: { userId: true, date: true } }),
    db.availability.findMany({ where: { userId: { in: alle } }, select: { userId: true, date: true } }),
    db.schedule.findMany({ where: { organizationId, branchId: branch.id }, include: { _count: { select: { briefings: true, shifts: { where: { deletedAt: null } } } } } }),
    db.balanceEntry.findMany({ where: { userId: { in: alle } }, select: { userId: true } }),
  ]);
  /** Tage, an denen eine Person schon eigene Eintraege hat - dort kommt nichts dazu. */
  const belegt = new Set(alteBuchungen.flatMap((b) => { const d = weekDate(b.shift.schedule.year, b.shift.schedule.weekNumber, b.shift.dayOfWeek); return [b.userId + d, ...(b.shift.shiftTo <= b.shift.shiftFrom ? [b.userId + addDate(d, 1)] : [])]; }));
  const eingetragen = new Set(alteVerfuegbarkeit.map((v) => v.userId + iso(v.date))), gestempelt = new Set(alteZeiten.map((r) => r.userId + iso(r.date)));
  const fehlt: Zeitraum[] = alteFehlzeiten.map((x) => ({ userId: x.userId, categoryId: x.categoryId, from: iso(x.dateFrom), to: iso(x.dateTo), status: x.status }));
  const abwesend = (userId: string, d: string) => fehlt.some((x) => x.userId === userId && x.status === "APPROVED" && x.from <= d && x.to >= d);

  // --- Abwesenheiten -------------------------------------------------------
  const urlaub = kategorien.find((k) => k.isVacation), kategorie = (name: string) => kategorien.find((k) => k.name === name);
  const fehlzeiten: Fehlzeit[] = [];
  /** Traegt nur ein, was sich mit nichts Vorhandenem ueberschneidet. */
  function fehlzeit(p: Person | undefined, k: { id: string } | undefined, from: string, to: string, status: AbsenceStatus, note: string | null = null) {
    if (!p || !k || from > to) return null;
    if (status !== "DECLINED" && fehlt.some((x) => x.userId === p.userId && x.from <= to && x.to >= from)) return null;
    for (let d = from; d <= to; d = addDate(d, 1)) if (belegt.has(p.userId + d)) return null;
    // Vergangenes wurde rund drei Wochen vorher beantragt, Kommendes in den letzten Tagen.
    const her = Math.max(0, Math.round((Date.parse(heute) - Date.parse(from)) / 86_400_000)), vorlauf = her ? her + 20 : 2 + Math.floor(rnd() * 12);
    const x = { id: id("abwesenheit"), userId: p.userId, categoryId: k.id, from, to, status, note, createdAt: vor(vorlauf) };
    fehlzeiten.push(x);
    if (status !== "DECLINED") fehlt.push(x);
    return x;
  }
  const eigeneFeiertage = new Set(feiertage.map((h) => iso(h.date)));
  /**
   * Reicht der Urlaub noch fuer diesen Zeitraum? Vorhandene Eintraege zaehlen mit,
   * auch offene Antraege: Genehmigt sie die Leitung, soll niemand ins Minus kommen.
   */
  function urlaubReicht(p: Person, from: string, to: string) {
    const m = mitglieder.find((x) => x.userId === p.userId), neu = neue.find((x) => x.userId === p.userId);
    const vertraege = m ? contractsOf(m) : [{ validFrom: "1970-01-01", hoursPerWeek: p.stunden, workDays: p.tage }];
    const eintraege = [...fehlt.filter((x) => x.userId === p.userId), { categoryId: urlaub!.id, from, to, status: "APPROVED" as const }].map((x) => {
      const k = kategorien.find((y) => y.id === x.categoryId);
      return { from: x.from, to: x.to, usesBalance: !!k?.usesBalance, isVacation: !!k?.isVacation, approved: !!k?.isVacation || x.status === "APPROVED" };
    });
    return [...new Set([from, to].map((d) => Number(d.slice(0, 4))))].every((y) => {
      const abweichend = m?.vacationYears.find((x) => x.year === y), tage = m ? abweichend?.days ?? m.vacationDays : urlaubstage(neu!);
      return tage === null || vacationDays(vertraege, eintraege, eigeneFeiertage, y, true) <= tage + (abweichend?.carryOver ?? 0);
    });
  }
  /** Urlaub in ganzen Wochen, vom Montag bis zum letzten Arbeitstag. Reicht der Anspruch nicht, wird er kuerzer. */
  function urlaubswoche(p: Person | undefined, y: number, kw: number, wochen: number, status: AbsenceStatus) {
    if (!p) return;
    const from = weekDate(y, kw, Math.min(...p.tage));
    let to = weekDate(y, kw + wochen - 1, Math.max(...p.tage));
    while (urlaub && to >= from && (!p.tage.includes(weekdayOf(to)) || !urlaubReicht(p, from, to))) to = addDate(to, -1);
    fehlzeit(p, urlaub, from, to, to < heute ? "APPROVED" : status);
  }
  // Je Beruf der Reihe nach, damit nicht alle aus einem Beruf gleichzeitig fehlen.
  const berufe = [...new Set(personen.map((p) => p.beruf))];
  for (const [b, beruf] of berufe.entries()) for (const [i, p] of personen.filter((x) => x.beruf === beruf).entries()) {
    for (const y of [jahr, jahr + 1]) {
      const kommend = y > jahr;
      urlaubswoche(p, y, 3 + ((i * 2 + b) % 8), 1, "APPROVED");
      urlaubswoche(p, y, 13 + ((i + b) % 7), 1, i % 3 === 2 ? "PENDING" : "APPROVED");
      urlaubswoche(p, y, 26 + ((i * 2 + b) % 11), 2, i % 4 === 1 ? "PENDING" : "APPROVED");
      if (!kommend) urlaubswoche(p, y, 39 + ((i + b * 2) % 6), 1, "APPROVED");
    }
  }
  const naechsterTag = (p: Person | undefined, ab: string) => { let d = ab; while (p && (!p.tage.includes(weekdayOf(d)) || zu.has(d))) d = addDate(d, 1); return d; };
  const einTag = (vorname: string, name: string, ab: number, status: AbsenceStatus, note: string | null = null) => { const p = nach(vorname), d = naechsterTag(p, addDate(heute, ab)); fehlzeit(p, kategorie(name), d, d, status, note); };
  einTag("sofia", "Fortbildung", 12, "APPROVED", "Rezeptur-Workshop");
  einTag("nils", "Fortbildung", 24, "APPROVED", "Notfallmedikamente");
  einTag("paul", "Überstundenabbau", 17, "APPROVED");
  einTag("clara", "Überstundenabbau", 31, "PENDING");
  einTag("finn", "Unbezahlt frei", 26, "PENDING", "Umzug");
  einTag("hanna", "Fortbildung", -38, "APPROVED", "Kosmetikberatung");
  { const p = nach("sofia"), d = naechsterTag(p, addDate(heute, 40)); fehlzeit(p, urlaub, d, addDate(d, 4), "DECLINED", "Kurzfristig, falls möglich"); }

  // --- Verfuegbarkeiten: an freien Tagen, damit sie dem Plan nicht widersprechen
  const verfuegbarkeit: Prisma.AvailabilityCreateManyInput[] = [];
  const angabe = (p: Person | undefined, wochentag: number, wochen: number, from: string, to: string, available: boolean, note: string | null) => {
    if (!p || p.tage.includes(wochentag)) return;
    for (let i = 1; i <= wochen; i++) {
      const d = addDate(montag0, i * 7 + wochentag - 1);
      if (!belegt.has(p.userId + d) && !eingetragen.has(p.userId + d)) verfuegbarkeit.push({ id: id("verfuegbar"), organizationId, userId: p.userId, date: tag(d), timeFrom: from, timeTo: to, available, note });
    }
  };
  angabe(nach("hanna"), 1, 8, "00:00", "23:59", false, "Weiterbildung");
  angabe(nach("nils"), 3, 8, "08:00", "13:00", true, null);
  angabe(nach("eva"), 2, 6, "13:00", "19:00", false, null);
  const unpassend = (userId: string, d: string) => verfuegbarkeit.some((v) => v.userId === userId && iso(v.date as Date) === d);

  // --- Arbeitsbereiche: nur, wenn es noch keine eigenen gibt ----------------
  const neueBereiche = bereiche.length ? [] : [...new Map(Object.values(BEREICHE).map((b) => [b.title, b])).values()].map((b) => ({ id: id("bereich"), organizationId, ...b }));
  const bereich = (schluessel: string) => neueBereiche.find((b) => b.title === BEREICHE[schluessel]?.title)?.id ?? null;

  // --- Wochenplaene --------------------------------------------------------
  const wochen: Woche[] = [];
  let uebersprungen = 0;
  for (let rel = -WOCHEN_ZURUECK; rel <= WOCHEN_VORAUS; rel++) {
    const montag = addDate(montag0, rel * 7), w = isoWeek(montag), plan = plaene.find((x) => x.year === w.year && x.weekNumber === w.weekNumber);
    // Plaene, in denen schon Schichten stehen, bleiben unberuehrt. Leere werden gefuellt.
    if (plan && (plan.deletedAt || plan._count.shifts)) { uebersprungen++; continue; }
    wochen.push({ rel, montag, ...w, scheduleId: plan?.id ?? id("plan"), isPublic: freigeben(plan, rel) || (plan?.isPublic ?? rel <= WOCHEN_VEROEFFENTLICHT), vorhanden: !!plan, freigeben: freigeben(plan, rel) });
  }
  const frei = (p: Person, d: string) => !abwesend(p.userId, d) && !belegt.has(p.userId + d) && !unpassend(p.userId, d);
  const { spanne, wochenFuellen } = planer({ offen: branch.openingHours as OpeningHours, zu, einplanbar, inhaberin, frei, bereich, id, rnd });
  const { schichten, notdienstfrei } = wochenFuellen(wochen);

  // Offene Plaetze in den kommenden Wochen, fuer "Wer kann?" und Anfragen.
  const offeneSchichten: Schicht[] = [];
  // Gibt es fuer die naechsten Tage schon einen Plan, kommen dort eigene Schichten dazu: zwei offene
  // und zwei fuer die Person, die gleich krank wird. Vorhandene Schichten bleiben, wie sie sind.
  const ausfallend = einplanbar.find((p) => p.vorname === "Paul" && p.neu);
  let zusatz = 0;
  for (let i = 1; i <= TAGE_ZUSATZ && zusatz < 4; i++) {
    const d = addDate(heute, i), s = spanne(d), w = isoWeek(d), plan = plaene.find((x) => !x.deletedAt && x._count.shifts && x.year === w.year && x.weekNumber === w.weekNumber);
    if (!s || !plan) continue;
    const beruf = zusatz === 1 ? "Apotheker" : "PTA", laenge = Math.min(510, s.bis - s.von), von = zusatz % 2 ? s.von : s.bis - laenge;
    const krankerDienst = zusatz % 2 === 0 && ausfallend && frei(ausfallend, d);
    const neu: Schicht = { id: id("schicht"), scheduleId: plan.id, date: d, ...w, rel: Math.floor((Date.parse(d) - Date.parse(montag0)) / (7 * 86_400_000)), isPublic: plan.isPublic, from: clock(von), to: clock(von + laenge), beruf, platz: 1, pause: pauseFuer(laenge - 30), credit: null, nacht: false, divisionId: bereich(beruf), title: null, wer: krankerDienst ? [{ userId: ausfallend.userId }] : [] };
    schichten.push(neu);
    if (!krankerDienst) offeneSchichten.push(neu);
    zusatz++;
  }
  for (const [rel, wochentag, beruf] of [[0, 5, "PTA"], [1, 4, "PTA"], [1, 6, "PTA"], [2, 1, "PKA"], [2, 5, "Apotheker"], [3, 2, "PTA"], [4, 4, "PTA"], [5, 3, "PKA"]] as const) {
    const s = schichten.filter((x) => x.rel === rel && !x.nacht && x.beruf === beruf && x.date > heute && weekdayOf(x.date) >= wochentag).sort((x, y) => x.date.localeCompare(y.date) || y.to.localeCompare(x.to))[0];
    if (s && !offeneSchichten.includes(s)) { s.platz++; offeneSchichten.push(s); }
  }
  const schichtAm = (userId: string, d: string) => schichten.find((s) => s.date === d && s.wer.some((b) => b.userId === userId));
  /** Kann ohne Bedenken uebernehmen: Beruf passt, frei, keine eigene Schicht und keine andere Angabe. */
  const kann = (p: Person, s: Schicht) => satisfies(s.beruf, p.quals) && frei(p, s.date) && !schichtAm(p.userId, s.date) && !notdienstfrei.has(p.userId + s.date) && !s.wer.some((b) => b.userId === p.userId);
  const vertretung = (s: Schicht, ausser: string[] = []) => einplanbar.filter((p) => !p.leitung && !ausser.includes(p.userId) && kann(p, s));

  // Jemand springt ein, obwohl eigentlich nicht verfuegbar.
  {
    const p = nach("hanna"), s = p && schichten.filter((x) => x.rel > 0 && x.isPublic && x.beruf === "PTA" && weekdayOf(x.date) === 1 && unpassend(p.userId, x.date) && !abwesend(p.userId, x.date) && !offeneSchichten.includes(x))[0];
    if (p && s) { s.platz++; s.wer.push({ userId: p.userId, stepsIn: true, offen: true }); }
  }

  // Krankheit erst nach dem Plan: Dann fehlt jemand in schon verteilten Schichten.
  const krank = kategorie("Krank");
  for (const [vorname, vorTagen, tage] of [["max", 47, 2], ["mia", 34, 3], ["finn", 26, 1], ["paul", 19, 4], ["eva", 12, 2]] as const) {
    const p = nach(vorname), d = naechsterTag(p, addDate(heute, -vorTagen));
    fehlzeit(p, krank, d, addDate(d, tage - 1), "APPROVED");
  }
  const akut = nach("paul"), naechste = akut && schichten.filter((s) => s.isPublic && s.date >= heute && s.date <= addDate(heute, 20) && s.wer.some((b) => b.userId === akut.userId)).map((s) => s.date).sort();
  if (akut && naechste?.length) {
    // Auch wenn die naechsten Wochen schon geplant waren, soll es Ausfaelle geben, fuer die jemand einspringen kann.
    const ende = [addDate(heute, 4), naechste[Math.min(2, naechste.length - 1)]].sort()[1];
    fehlzeit(akut, krank, addDate(heute, -1), ende, "APPROVED");
  }

  // --- Anfragen zu Schichten -----------------------------------------------
  const antraege: Prisma.ModRequestCreateManyInput[] = [], anfragen: Prisma.ShiftOfferCreateManyInput[] = [];
  const antrag = (s: Schicht, userId: string, more: Partial<Prisma.ModRequestCreateManyInput>) => { const x = { id: id("antrag"), shiftId: s.id, userId, sentAt: vor(1, 3), ...more }; antraege.push(x); return x; };
  const verplant: string[] = [];
  for (const [i, s] of offeneSchichten.filter((x) => x.isPublic).entries()) {
    const p = vertretung(s, verplant)[0];
    if (!p || i > 3) continue;
    verplant.push(p.userId);
    antrag(s, p.userId, { kind: "TAKEOVER", agreed: true, note: ["Passt mir gut, ich brauche noch Stunden.", "Kann ich gern machen.", null, "Falls sonst niemand möchte."][i], sentAt: vor(i, 4) });
  }
  let tausche = 0;
  for (const s of schichten.filter((x) => x.isPublic && !x.nacht && x.date > addDate(heute, 4) && x.beruf !== "Bote").sort((x, y) => x.date.localeCompare(y.date))) {
    if (tausche >= 3) break;
    const p = personen.find((x) => !x.leitung && !abwesend(x.userId, s.date) && s.wer.some((b) => b.userId === x.userId && !b.stepsIn) && !antraege.some((a) => a.userId === x.userId)), wer = vertretung(s);
    // Jede Anfrage an einem anderen Tag, sonst schliessen sie sich gegenseitig aus.
    if (!p || !wer.length || antraege.some((a) => schichten.find((x) => x.id === a.shiftId)?.date === s.date)) continue;
    // Einer der Tausche wartet schon auf die Entscheidung der Leitung.
    antrag(s, p.userId, { kind: "SWAP", note: ["Arzttermin am Nachmittag", "Familienfeier", null][tausche], ...(tausche === 0 ? { targetUserId: wer[0].userId, agreed: true } : {}) });
    tausche++;
  }
  const frueher = schichten.filter((s) => s.date < heute && !s.nacht && s.wer.length > 1);
  if (frueher.length > 6) {
    const [a, b] = [frueher[Math.floor(frueher.length / 3)], frueher[Math.floor(frueher.length / 2)]];
    antrag(a, a.wer[0].userId, { kind: "TAKEOVER", agreed: true, state: "ACCEPTED", sentAt: vor(40) });
    const p = personen.find((x) => !x.leitung && satisfies(b.beruf, x.quals) && !b.wer.some((y) => y.userId === x.userId));
    if (p) antrag(b, p.userId, { kind: "TAKEOVER", agreed: true, state: "DECLINED", sentAt: vor(30) });
  }
  const ausfall = schichten.filter((s) => s.isPublic && s.date > heute && s.wer.some((b) => abwesend(b.userId, s.date))).sort((x, y) => x.date.localeCompare(y.date));
  for (const s of ausfall.filter((x) => vertretung(x).length).slice(0, 2)) for (const [i, p] of vertretung(s).slice(0, 2).entries())
    anfragen.push({ id: id("anfrage"), shiftId: s.id, userId: p.userId, askedBy: inhaberin, state: i ? "DECLINED" : "OPEN", createdAt: vor(0, 7), answeredAt: i ? vor(0, 5) : null });

  // --- Arbeitszeiten bis gestern -------------------------------------------
  const zeiten = arbeitszeiten(schichten, { heute, organizationId, branchId: branch.id, gestempelt, abwesend, id, rnd });
  const korrekturen: Prisma.TimeCorrectionCreateManyInput[] = [];
  const letzte = zeiten.filter((z) => z.type === "MANUAL" && z.userId !== inhaberin && z.userId !== leitung2?.userId).sort((x, y) => +(y.date as Date) - +(x.date as Date));
  for (const [i, status, grund, plus] of [[2, "PENDING", "Beim Ausstempeln vergessen, die Lieferung kam noch.", 30], [9, "PENDING", "Bin früher gegangen, war so abgesprochen.", -45], [40, "DECLINED", "Bitte prüfen, ich war länger da.", 60]] as const) {
    const z = letzte[i];
    if (!z) continue;
    const timeTo = clock(minuteOfDay(z.timeTo!) + plus);
    korrekturen.push({ id: id("korrektur"), organizationId, recordId: z.id!, requesterId: z.userId, reason: grund, status, before: snapshot({ durationHours: null, durationMinutes: null, categoryId: null, comment: null, ...z } as Parameters<typeof snapshot>[0]), proposed: { timeTo }, createdAt: vor(status === "PENDING" ? 1 : 20), ...(status === "PENDING" ? {} : { reviewedBy: inhaberin, reviewedAt: vor(19) }) });
  }

  // --- Stundenabweichungen (sichtbar, wenn der Dienstplan als geleistet gilt)
  const stunden: Prisma.BalanceEntryCreateManyInput[] = [];
  for (const [vorname, vorTagen, minutes, reason, status] of [
    ["lea", 9, 45, "Rezeptur dauerte länger", "APPROVED"], ["paul", 15, 90, "Inventur vorbereitet", "APPROVED"], ["sofia", 22, -60, "Früher gegangen, war ruhig", "APPROVED"], ["jan", 30, 60, "Schulung nach Ladenschluss", "APPROVED"],
    ["hanna", 4, 30, "Kundin beraten, Laden war schon zu", "PENDING"], ["mia", 5, 75, "Große Lieferung eingeräumt", "PENDING"], ["finn", 16, 120, "Berufsschule länger", "DECLINED"],
  ] as const) {
    const p = nach(vorname);
    if (p) stunden.push({ id: id("stunden"), organizationId, userId: p.userId, date: tag(addDate(heute, -vorTagen)), minutes, reason, status, createdBy: p.userId, createdAt: vor(vorTagen), ...(status === "PENDING" ? {} : { reviewedBy: inhaberin, reviewedAt: vor(Math.max(1, vorTagen - 2)) }) });
  }

  // --- Nachrichten, Standortmeldungen, Notizen ------------------------------
  const nachrichten: Prisma.MessageCreateManyInput[] = [], empfang: Prisma.MessageRecipientCreateManyInput[] = [];
  const nachricht = (von: string | undefined, an: (string | undefined)[], subject: string, body: string, wann: Date, gelesen: number, more: Partial<Prisma.MessageCreateManyInput> = {}) => {
    const empfaenger = [...new Set(an)].filter((x): x is string => !!x && x !== von);
    if (!von || !empfaenger.length) return undefined;
    const messageId = id("nachricht");
    nachrichten.push({ id: messageId, organizationId, senderId: von, subject, body, createdAt: wann, ...more });
    // Schon zugestellt: Der Server schickt dafuer weder Push noch E-Mail.
    empfang.push(...empfaenger.map((userId) => ({ messageId, userId, isRead: rnd() < gelesen, deliveredAt: wann })));
    return messageId;
  };
  const tom = nach("tom")?.userId, lea = nach("lea")?.userId, sofia = nach("sofia")?.userId, mia = nach("mia")?.userId;
  nachricht(inhaberin, alle, "Teamsitzung im neuen Jahr", "Hallo zusammen,\n\nwir treffen uns am ersten Mittwoch im Monat um 18:45 Uhr im Pausenraum. Themen: Urlaubsplanung, neue Rezepturwaage und Verteilung der Notdienste.\n\nWer etwas ergänzen möchte, schreibt mir bitte.", vor(6), 0.7);
  nachricht(inhaberin, alle, "Urlaubswünsche bitte eintragen", "Bitte tragt eure Wünsche für den Sommer bis Ende des Monats ein, dann kann ich früh zusagen.", vor(13), 0.85);
  nachricht(leitung2?.userId, einplanbar.filter((p) => p.beruf === "PTA").map((p) => p.userId), "Neue Rezepturwaage", "Die neue Waage steht. Bitte vor der ersten Benutzung kurz die Einweisung bei mir abholen.", vor(4), 0.5);
  const frage = nachricht(sofia, [leitung2?.userId ?? inhaberin], "Frage zum Workshop", "Zählt die Fahrzeit zum Workshop als Arbeitszeit?", vor(3), 1);
  nachricht(leitung2?.userId, [sofia], "Re: Frage zum Workshop", "Ja, bitte trag sie einfach mit ein.", vor(2, 20), 0, frage ? { parentId: frage } : {});
  nachricht(mia, [inhaberin], "Kühlware", "Die Kühllieferung kommt nächste Woche schon am Dienstag. Ich bin da und räume sie ein.", vor(1, 6), 0);
  nachricht(tom, [inhaberin], "Notdienst", "Ich kann im nächsten Monat gern einen Notdienst mehr übernehmen.", vor(2, 2), 0);
  nachricht(inhaberin, [tom, lea], "Danke fürs Einspringen", "Danke euch, dass ihr letzte Woche so kurzfristig geholfen habt.", vor(8), 0.5);
  const spanText = (x: Fehlzeit) => [x.from, x.to].map((d) => d.split("-").reverse().join(".")).join(" bis ");
  for (const x of fehlzeiten.filter((y) => y.status === "PENDING").slice(0, 4)) nachricht(x.userId, [inhaberin], "Neuer Abwesenheitsantrag", spanText(x) + " · " + kategorien.find((k) => k.id === x.categoryId)!.name, x.createdAt, 0.4, { teaser: spanText(x), link: sprungziel.abwesenheit({ id: x.id, dateFrom: tag(x.from), status: x.status }) });
  const inWorten = (s: Schicht) => shiftText({ shiftFrom: s.from, shiftTo: s.to, dayOfWeek: weekdayOf(s.date), schedule: { year: s.year, weekNumber: s.weekNumber, branch } });
  for (const a of antraege.filter((x) => (x.state ?? "OPEN") === "OPEN")) nachricht(a.userId, [inhaberin, leitung2?.userId], "Neuer Schichtantrag", (a.kind === "SWAP" ? "Zum Tausch angeboten: " : "Angefragt wurde die offene Schicht ") + inWorten(schichten.find((s) => s.id === a.shiftId)!) + ".", a.sentAt as Date, 0.4, { shiftId: a.shiftId, link: sprungziel.antrag(a.id!) });
  for (const o of anfragen.filter((x) => x.state === "OPEN")) nachricht(inhaberin, [o.userId], "Kannst du einspringen?", inWorten(schichten.find((s) => s.id === o.shiftId)!) + ". Die erste Zusage gilt.", o.createdAt as Date, 0, { shiftId: o.shiftId, link: sprungziel.schicht(o.shiftId) });

  const inhaberMitglied = personen.find((p) => p.userId === inhaberin)?.memberId;
  const meldungen: Prisma.BranchIssueCreateManyInput[] = ([
    ["Kühlschrank 2 zeigt 9 Grad", "Seit heute früh über dem Grenzwert. Die Ware steht vorerst in Kühlschrank 1.", "OPEN", leitung2?.memberId ?? inhaberMitglied, lea, 0],
    ["Belegdrucker an Kasse 3 klemmt", "Papier staut sich nach jedem zweiten Beleg. Der Techniker ist bestellt.", "IN_PROGRESS", inhaberMitglied, mia, 5],
    ["Automatiktür öffnet verzögert", "Vor allem morgens. Bitte beobachten.", "OPEN", null, tom, 9],
    ["Lampe im Lager defekt", "Leuchtmittel getauscht.", "RESOLVED", inhaberMitglied, mia, 24],
  ] as const).map(([title, description, status, assigneeMemberId, createdById, tage]) => ({ id: id("meldung"), organizationId, branchId: branch.id, title, description, status, assigneeMemberId, createdById, createdAt: vor(tage, 2), updatedAt: vor(Math.max(0, tage - 2), 2), resolvedAt: status === "RESOLVED" ? vor(22) : null }));
  const notizen: Prisma.EmployeeNoteCreateManyInput[] = ([["finn", "Zwischenprüfung im Frühjahr, bis dahin mehr Zeit in der Rezeptur einplanen."], ["sofia", "Möchte langfristig auf 35 Stunden erhöhen."], ["nils", "Übernimmt gern Samstage."]] as const)
    .flatMap(([vorname, text], i) => { const p = nach(vorname); return p?.neu ? [{ id: id("notiz"), organizationId, subjectId: p.userId, authorId: inhaberin, text, createdAt: vor(20 + i * 7) }] : []; });

  // Urlaubssperre nur, wenn es noch keine gibt.
  const inventur = weekDate(jahr + 1, 27, 1);
  const sperre = (await db.calendarPeriod.count({ where: { organizationId, kind: "BLOCKED" } })) ? null : { id: id("sperre"), organizationId, kind: "BLOCKED" as const, name: "Inventur", dateFrom: tag(inventur), dateTo: tag(addDate(inventur, 5)) };

  // Stundenkonto ab Beginn der Plaene: nur, wo noch gar nichts eingetragen ist.
  const unberuehrt = mitglieder.filter((m) => m.isActive && !m.balanceStart && !m.balanceStartMinutes && !m.contracts.length && !alteZeiten.some((r) => r.userId === m.userId) && !konten.some((e) => e.userId === m.userId));

  const planZaehlt = einstellung?.balanceSource === "PLANNED", geleistet = leistung(planZaehlt, schichten, zeiten, abwesend);
  if (planZaehlt) for (const b of alteBuchungen) { const d = weekDate(b.shift.schedule.year, b.shift.schedule.weekNumber, b.shift.dayOfWeek); if (b.shift.schedule.isPublic && !abwesend(b.userId, d)) geleistet.plus(b.userId, d, creditedMinutes(b.shift)); }
  if (planZaehlt) for (const e of stunden) if (e.status === "APPROVED") geleistet.plus(e.userId, iso(e.date as Date), e.minutes);
  const kontoAb = new Map(personen.filter((p) => p.neu || unberuehrt.some((m) => m.userId === p.userId)).map((p) => {
    const weg = fehlt.filter((x) => x.userId === p.userId).map((x) => { const k = kategorien.find((y) => y.id === x.categoryId); return { from: x.from, to: x.to, usesBalance: !!k?.usesBalance, isVacation: !!k?.isVacation, approved: x.status === "APPROVED" }; });
    return [p.memberId, kontoBeginn(beginn, heute, p.neu ? ANFANGSSTAND[p.email] ?? 0 : 0, (d) => dailyTarget([{ validFrom: "1970-01-01", hoursPerWeek: p.stunden, workDays: p.tage }], weg, zu, d), (d) => geleistet.am(p.userId, d)).start];
  }));
  const spaeter = [...kontoAb.values()].filter((d) => d !== beginn).length;

  // Handynummer nur, wo weder Handy noch Telefon steht.
  const ohneNummer = mitglieder.filter((m) => !m.user.mobile?.trim() && !m.user.phone?.trim()).map((m) => ({ userId: m.userId, mobile: handy(11 + BEISPIEL.indexOf(m.user.email)) }));

  const buchungen = schichten.reduce((sum, s) => sum + s.wer.length, 0), dienste = schichten.filter((s) => s.nacht).length;
  bericht.push(
    `${zahl(neue.length, "Person", "Personen")}: ${neue.map((p) => p.vorname + " " + p.nachname + " (" + p.beruf + ")").join(", ") || "keine, alle Adressen gibt es schon"}`,
    `${zahl(wochen.length, "Wochenplan", "Wochenpläne")} mit ${schichten.length} Schichten, ${buchungen} Einteilungen und ${zahl(dienste, "Notdienst", "Notdiensten")}${uebersprungen ? `; ${zahl(uebersprungen, "Woche hatte", "Wochen hatten")} schon einen Plan und ${uebersprungen === 1 ? "bleibt" : "bleiben"}, wie ${uebersprungen === 1 ? "sie ist" : "sie sind"}, dazu ${zahl(zusatz, "Schicht", "Schichten")} zum Ausprobieren in den nächsten Tagen` : ""}`,
    ...freigabeText(wochen),
    `${fehlzeiten.length} Abwesenheiten, davon ${fehlzeiten.filter((x) => x.status === "PENDING").length} noch zu entscheiden; ${ausfall.length} Schichten mit Ausfall`,
    `${antraege.length} Schichtanträge, ${anfragen.length} Anfragen zum Einspringen, ${zahl(offeneSchichten.length, "offener Platz", "offene Plätze")}, ${verfuegbarkeit.length} Angaben zur Verfügbarkeit`,
    `${zeiten.length} Arbeitszeiten, ${korrekturen.length} Zeitkorrekturen, ${stunden.length} Stundenabweichungen`,
    `${nachrichten.length} Nachrichten, ${meldungen.length} Standortmeldungen, ${notizen.length} Notizen, ${neueBereiche.length} Arbeitsbereiche${sperre ? ", 1 Urlaubssperre" : ""}`,
    `Stundenkonto beginnt am ${datum(beginn)} für ${zahl(unberuehrt.length, "vorhandene Person", "vorhandene Personen")} ohne eigene Zeiten und Stunden${spaeter ? `; bei ${zahl(spaeter, "Person", "Personen")} später, weil davor Einträge fehlen` : ""}`,
    `Handynummer für ${zahl(ohneNummer.length, "vorhandene Person", "vorhandene Personen")} ohne Nummer`,
  );
  if (!schreiben) return { neu: true, bericht };

  const passwordHash = await bcrypt.hash(passwort, 12);
  await db.$transaction(async (tx) => {
    // Zuerst der Merker: Laufen zwei Aufrufe gleichzeitig, scheitert einer hier und schreibt nichts.
    await tx.serverSetting.create({ data: { key: MERKER_NACHTRAG, value: "gleich enthalten" } });
    await tx.serverSetting.create({ data: { key: MERKER, value: "am " + datum(heute) } });
    await tx.user.createMany({ data: neue.map((p) => ({ id: p.userId, email: adresse(p.vorname), firstName: p.vorname, lastName: p.nachname, mobile: p.mobil, phone: p.telefon, passwordHash, createdAt: vor(400) })) });
    await tx.organizationMember.createMany({ data: neue.map((p, i) => ({ id: p.memberId, organizationId, userId: p.userId, role: p.rolle ?? "EMPLOYEE", isActivated: true, position: p.beruf, qualifications: [p.beruf], employmentType: p.art, targetHoursPerWeek: p.stunden, workDays: p.tage, vacationDays: urlaubstage(p), joinedAt: vor(700 + i * 90), balanceStart: tag(kontoAb.get(p.memberId)!), balanceStartMinutes: ANFANGSSTAND[adresse(p.vorname)] ?? 0 })) });
    await tx.vacationYear.createMany({ data: neue.filter((p) => p.uebertrag).map((p) => ({ id: id("resturlaub"), memberId: p.memberId, year: jahr + 1, carryOver: p.uebertrag! })) });
    await tx.branchAccess.createMany({ data: neue.map((p) => ({ id: id("freigabe"), organizationId, memberId: p.memberId, branchId: branch.id, rights: p.rolle === "MANAGER" ? BRANCH_RIGHTS.map((r) => r.key) : ["REQUEST_SHIFTS" as const] })) });
    if (leitung2?.neu) await tx.staffAssignment.createMany({ data: personen.filter((p) => !p.leitung).map((p) => ({ id: id("zuordnung"), organizationId, managerMemberId: leitung2.memberId, employeeMemberId: p.memberId, rights: STAFF_RIGHTS.map((r) => r.key) })) });
    for (const m of unberuehrt) await tx.organizationMember.update({ where: { id: m.id }, data: { balanceStart: tag(kontoAb.get(m.id)!) } });
    for (const x of ohneNummer) await tx.user.update({ where: { id: x.userId }, data: { mobile: x.mobile } });
    const finn = neue.find((p) => p.vorname === "Finn"), sofia2 = neue.find((p) => p.vorname === "Sofia");
    await tx.userContact.createMany({ data: [
      ...(finn ? [{ id: id("kontakt"), userId: finn.userId, label: "Notfallkontakt", value: "040 66969201", note: "Vera Modell" }] : []),
      ...(sofia2 ? [{ id: id("kontakt"), userId: sofia2.userId, label: "Privat", value: "040 66969202", note: "Nur abends" }] : []),
    ] });
    await tx.division.createMany({ data: neueBereiche });
    await tx.schedule.createMany({ data: wochen.filter((w) => !w.vorhanden).map((w) => ({ id: w.scheduleId, organizationId, branchId: branch.id, year: w.year, weekNumber: w.weekNumber, isPublic: w.isPublic })) });
    await veroeffentlichen(tx, wochen);
    await tx.shift.createMany({ data: schichten.map(schichtDaten) });
    await tx.booking.createMany({ data: schichten.flatMap((s) => s.wer.map((b) => ({ id: id("einteilung"), shiftId: s.id, userId: b.userId, bookedBy: inhaberin, stepsIn: !!b.stepsIn, confirmedAt: (!s.isPublic && s.rel > 0) || b.offen || (s.rel > 0 && rnd() < 0.12 + s.rel * 0.12) ? null : vor(Math.max(0, -s.rel) * 7 + 2) }))) });
    await tx.absence.createMany({ data: fehlzeiten.map((x) => ({ id: x.id, userId: x.userId, categoryId: x.categoryId, dateFrom: tag(x.from), dateTo: tag(x.to), status: x.status, note: x.note, createdAt: x.createdAt, updatedAt: x.createdAt })) });
    await tx.availability.createMany({ data: verfuegbarkeit });
    await tx.modRequest.createMany({ data: antraege });
    await tx.shiftOffer.createMany({ data: anfragen });
    await tx.timeRecord.createMany({ data: zeiten });
    await tx.timeCorrection.createMany({ data: korrekturen });
    await tx.balanceEntry.createMany({ data: stunden });
    await tx.message.createMany({ data: nachrichten });
    await tx.messageRecipient.createMany({ data: empfang });
    await tx.branchIssue.createMany({ data: meldungen });
    await tx.employeeNote.createMany({ data: notizen });
    if (sperre) await tx.calendarPeriod.create({ data: sperre });
    await tx.auditEntry.create({ data: { organizationId, actor: "Testdaten", action: `Erfundene Testdaten eingespielt (${neue.length} Konten, davon ${neue.filter((p) => p.rolle === "MANAGER").length} mit der Rolle Manager)` } });
  }, { timeout: 120_000, maxWait: 20_000 });
  return { neu: true, bericht };
}

async function main() {
  pruefeAdresse(process.env.DATABASE_URL);
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  try {
    const schreiben = process.argv.includes("--einspielen"), passwort = process.env.DEMO_PASSWORD || "Demo-" + randomBytes(9).toString("base64url") + "1a";
    const { neu, bericht } = await testdaten(db, { schreiben, passwort });
    if (neu) console.log(schreiben ? "Eingespielt:" : "Das käme dazu (noch nichts geändert):");
    for (const zeile of bericht) console.log((neu ? "- " : "") + zeile);
    if (neu && !schreiben) console.log("\nZum Einspielen: npm run db:testdaten -- --einspielen");
    if (neu && schreiben) console.log(process.env.DEMO_PASSWORD ? "\nPasswort der neuen Personen: DEMO_PASSWORD aus der .env" : "\nPasswort der neuen Personen: " + passwort);
  } finally { await db.$disconnect(); }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
