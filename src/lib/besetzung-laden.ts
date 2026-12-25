/** Laedt fuer einen Standort, wer an welchen Tagen wann vor Ort ist. */
import { db } from "./db";
import { ApiError } from "./errors";
import { addDate, berlinDate, berlinTime, isoWeek, minuteOfDay, pauseMinutes, validDate } from "./berlin";
import { assertCan, canStaff, type Access } from "./access";
import { satisfies } from "./checks";
import { branchDemand, toCheckShift } from "./plan-checks";
import { ineffectiveBookings, shiftInclude } from "./planning";
import { tagesBesetzung, type Luecke, type Spanne, type TagesBesetzung } from "./besetzung";

/** Ein Balken der Tagesansicht. */
export type Einsatz = Spanne & { shiftId: string; shiftFrom: string; shiftTo: string; titel: string | null; notdienst: boolean };
export type PersonAmTag = { userId: string; name: string; beruf: string | null; faelltAus: boolean; einsaetze: Einsatz[] };
export type OffenerPlatz = Einsatz & { plaetze: number };
/** anfrage: Schicht mit freiem Platz, die in die Luecke faellt; neu: ein Teil der Luecke liegt in keiner solchen Schicht. */
export type LueckeMitWeg = Luecke & { vorbei: boolean; anfrage: { shiftId: string; shiftFrom: string; shiftTo: string } | null; neu: boolean };
export type BesetzungTag = Omit<TagesBesetzung, "luecken"> & { scheduleId: string | null; luecken: LueckeMitWeg[]; personen: PersonAmTag[]; offen: OffenerPlatz[]; pausen: boolean };
export type Besetzung = { regeln: number; tage: BesetzungTag[] };

const HOECHSTENS = 45;

/** Nur fuer die Planung, wie die Hinweise zum Plan: Ausfaelle anderer sind Personaldaten. */
export async function standortBesetzung(a: Access, branchId: string, von: string, bis: string): Promise<Besetzung> {
  if (!validDate(von) || !validDate(bis) || bis < von || bis > addDate(von, HOECHSTENS - 1)) throw new ApiError("Ungültiger Zeitraum.");
  const branch = await db.branch.findFirst({ where: { id: branchId, organizationId: a.orgId }, select: { id: true } });
  if (!branch) throw new ApiError("Nicht gefunden.", 404);
  assertCan(a, "VIEW_SCHEDULE", branchId);
  if (!a.isAdmin && a.role !== "MANAGER") throw new ApiError("Keine Berechtigung.", 403);

  const dates: string[] = [];
  for (let d = von; d <= bis; d = addDate(d, 1)) dates.push(d);
  // Der Vortag gehoert dazu: ein Notdienst reicht in den Morgen.
  const weeks = [...new Map([addDate(von, -1), ...dates].map(isoWeek).map((w) => [w.year + "-" + w.weekNumber, w])).values()];
  const [demand, rows] = await Promise.all([
    branchDemand(db, a.orgId, branchId, dates),
    db.shift.findMany({
      where: { deletedAt: null, schedule: { organizationId: a.orgId, branchId, deletedAt: null, OR: weeks.map((w) => ({ year: w.year, weekNumber: w.weekNumber })) } },
      include: shiftInclude,
      orderBy: [{ shiftFrom: "asc" }, { shiftTo: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    }),
  ]);
  const [weg, members] = await Promise.all([
    ineffectiveBookings(db, a.orgId, rows),
    db.organizationMember.findMany({ where: { organizationId: a.orgId, userId: { in: [...new Set(rows.flatMap((s) => s.bookings.map((b) => b.userId)))] } }, select: { userId: true, position: true, qualifications: true } }),
  ]);
  const wirksam = rows.map((s) => toCheckShift(s, weg)), quals = new Map(members.map((m) => [m.userId, m.qualifications]));
  // Taetigkeit und Qualifikation gehoeren zum Personalprofil.
  const beruf = new Map(members.filter((m) => a.isAdmin || canStaff(a, "VIEW_PROFILE", m.userId) || canStaff(a, "ASSIGN_SHIFTS", m.userId)).map((m) => [m.userId, m.position || m.qualifications[0] || null]));
  const plaene = new Map(rows.map((s) => [s.schedule.year + "-" + s.schedule.weekNumber, s.scheduleId]));
  const jetzt = Date.parse(berlinDate()) / 60000 + minuteOfDay(berlinTime());

  const tage = dates.map((date): BesetzungTag => {
    const basis = Date.parse(date) / 60000, woche = isoWeek(date), scheduleId = plaene.get(woche.year + "-" + woche.weekNumber) ?? null;
    const tag = tagesBesetzung(date, demand.opening, demand.holidays, demand.needs, wirksam, quals, !!scheduleId);
    const personen = new Map<string, PersonAmTag>(), offen: OffenerPlatz[] = [];
    let pausen = false;
    rows.forEach((s, i) => {
      const { start, end } = wirksam[i], anfang = Math.max(0, start - basis), ende = Math.min(1440, end - basis);
      if (anfang >= ende) return;
      const einsatz: Einsatz = { von: anfang, bis: ende, shiftId: s.id, shiftFrom: s.shiftFrom, shiftTo: s.shiftTo, titel: s.title, notdienst: s.kind === "NIGHT_DUTY" };
      for (const b of s.bookings) {
        const aus = weg.has(b.id), key = b.userId + (aus ? "-aus" : "");
        if (!aus && pauseMinutes(s) > 0) pausen = true;
        const person = personen.get(key) ?? { userId: b.userId, name: b.user.firstName + " " + b.user.lastName, beruf: beruf.get(b.userId) ?? null, faelltAus: aus, einsaetze: [] };
        person.einsaetze.push(einsatz);
        personen.set(key, person);
      }
      const plaetze = s.maxEmployees - wirksam[i].userIds.length;
      if (plaetze > 0) offen.push({ ...einsatz, plaetze });
    });
    const freie = new Map(offen.map((o) => [o.shiftId, o]));
    const luecken = tag.luecken.map((l): LueckeMitWeg => {
      const passend = rows
        .filter((s) => !l.qualifikation || !s.requiredQualifications.length || satisfies(l.qualifikation, s.requiredQualifications))
        .flatMap((s) => freie.get(s.id) ?? [])
        .map((o) => ({ o, deckt: Math.min(o.bis, l.bis) - Math.max(o.von, l.von) }))
        .filter((x) => x.deckt > 0)
        .sort((x, y) => y.deckt - x.deckt)[0];
      const anfrage = passend ? { shiftId: passend.o.shiftId, shiftFrom: passend.o.shiftFrom, shiftTo: passend.o.shiftTo } : null;
      return { ...l, vorbei: basis + l.bis <= jetzt, anfrage, neu: !passend || passend.deckt < Math.min(1440, l.bis) - l.von };
    });
    const beginn = (p: PersonAmTag) => p.einsaetze[0].von;
    return { ...tag, scheduleId, luecken, personen: [...personen.values()].sort((x, y) => Number(x.faelltAus) - Number(y.faelltAus) || beginn(x) - beginn(y) || x.name.localeCompare(y.name, "de")), offen, pausen };
  });
  return { regeln: demand.rules, tage };
}
