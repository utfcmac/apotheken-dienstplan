import type { Prisma, Shift, Schedule } from "@prisma/client";
import { ApiError } from "./errors";
import { addDate, isoWeek, localMinutes, minuteOfDay, overlaps, rangeMinutes, shiftMinutes, shiftRange } from "./berlin";
import { clock, norm, satisfies } from "./checks";
import { can, type Access } from "./access";
import { audit, fullName } from "./audit";
import { grantOwnBranch } from "./own-branch";
import { sprungziel } from "./sprungziele";

type Tx = Prisma.TransactionClient;

export const publicUser = { id: true, firstName: true, lastName: true, nickname: true, profileImage: true } as const;
export const branchView = { id: true, name: true, address: true, meetingPoint: true, notes: true, positions: true, isActive: true } as const;
export const shiftInclude = {
  schedule: { include: { branch: { select: branchView } } },
  division: true,
  bookings: { include: { user: { select: publicUser } } },
} as const;
/** Schicht in Worten für Nachrichten: "Di., 29.12., 08:00–16:30 · Hauptapotheke". */
export const shiftText = (s: { shiftFrom: string; shiftTo: string; dayOfWeek: number; schedule: { year: number; weekNumber: number; branch?: { name: string } | null } }) =>
  new Date(shiftRange(s).date + "T12:00:00Z").toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" }) + ", " + s.shiftFrom + "–" + s.shiftTo + (s.schedule.branch ? " · " + s.schedule.branch.name : "");
export type PlannedShift = Shift & { schedule: Schedule };
export type ShiftWithRelations = Prisma.ShiftGetPayload<{ include: typeof shiftInclude }>;

/** Letzter Kalendertag, den eine Schicht beruehrt (Nachtschichten enden am Folgetag). */
export function lastShiftDate(shift: { dayOfWeek: number; shiftFrom: string; shiftTo: string; schedule: { year: number; weekNumber: number } }) {
  const range = shiftRange(shift);
  return minuteOfDay(shift.shiftFrom) + shiftMinutes(shift) > 1440 ? addDate(range.date, 1) : range.date;
}

type Range = { start: number; end: number };
/** Alles, was fuer die Pruefung einer Einteilung noetig ist - einmal geladen, fuer viele Personen nutzbar. */
export type AssignmentData = {
  members: Map<string, { isActive: boolean; position: string | null; qualifications: string[] }>;
  branches: Map<string, { isActive: boolean; positions: string[] }>;
  divisions: Map<string, { isSystem: boolean; members: { userId: string }[] }>;
  absences: { userId: string; from: string; to: string; category: string }[];
  bookings: (Range & { userId: string; shiftId: string })[];
  windows: (Range & { userId: string; available: boolean })[];
};

/** Laedt Personen, Abwesenheiten, Buchungen und Verfuegbarkeiten rund um diese Schichten. */
export async function loadAssignmentData(tx: Tx, orgId: string, shifts: PlannedShift[], userIds: string[]): Promise<AssignmentData> {
  const dates = shifts.flatMap((s) => [shiftRange(s).date, lastShiftDate(s)]).sort();
  const first = dates[0], last = dates[dates.length - 1];
  const weeks = [...new Map([-7, 0, 7].flatMap((n) => [...new Set(dates)].map((d) => isoWeek(addDate(d, n)))).map((w) => [w.year + "-" + w.weekNumber, w])).values()];
  const [members, branches, divisions, absences, bookings, windows] = await Promise.all([
    tx.organizationMember.findMany({ where: { organizationId: orgId, userId: { in: userIds } }, select: { userId: true, isActive: true, position: true, qualifications: true } }),
    tx.branch.findMany({ where: { organizationId: orgId, id: { in: [...new Set(shifts.map((s) => s.schedule.branchId).filter((x): x is string => !!x))] } }, select: { id: true, isActive: true, positions: true } }),
    tx.division.findMany({ where: { organizationId: orgId, id: { in: [...new Set(shifts.map((s) => s.divisionId).filter((x): x is string => !!x))] } }, select: { id: true, isSystem: true, members: { select: { userId: true } } } }),
    tx.absence.findMany({ where: { userId: { in: userIds }, status: "APPROVED", category: { organizationId: orgId }, dateFrom: { lte: new Date(last) }, dateTo: { gte: new Date(first) } }, select: { userId: true, dateFrom: true, dateTo: true, category: { select: { name: true } } } }),
    tx.booking.findMany({ where: { userId: { in: userIds }, shift: { deletedAt: null, schedule: { deletedAt: null, organizationId: orgId, OR: weeks.map((w) => ({ year: w.year, weekNumber: w.weekNumber })) } } }, include: { shift: { include: { schedule: true } } } }),
    tx.availability.findMany({ where: { organizationId: orgId, userId: { in: userIds }, date: { gte: new Date(addDate(first, -1)), lte: new Date(addDate(last, 1)) } } }),
  ]);
  return {
    members: new Map(members.map((m) => [m.userId, m])),
    branches: new Map(branches.map((b) => [b.id, b])),
    divisions: new Map(divisions.map((d) => [d.id, d])),
    absences: absences.map((x) => ({ userId: x.userId, from: x.dateFrom.toISOString().slice(0, 10), to: x.dateTo.toISOString().slice(0, 10), category: x.category.name })),
    bookings: bookings.map((b) => ({ userId: b.userId, shiftId: b.shiftId, ...shiftRange(b.shift) })),
    windows: windows.map((w) => { const start = w.date.getTime() / 60000 + minuteOfDay(w.timeFrom); return { userId: w.userId, available: w.available, start, end: start + rangeMinutes(w.timeFrom, w.timeTo) }; }),
  };
}

/**
 * Was einer Einteilung im Weg steht.
 * away: Die Person ist zu dieser Zeit laut eigener Angabe nicht da. Sie darf
 * gefragt werden und nach ihrer Zusage einspringen. Alles andere bleibt gesperrt.
 */
export type Obstacle = {
  kind: "person" | "absent" | "busy" | "away";
  /** Ganzer Satz fuer Fehlermeldungen, ohne Grund einer Abwesenheit. */
  text: string;
  /** Kurz fuer die Auswahlliste, ebenfalls ohne Grund einer Abwesenheit. */
  short: string;
  /** Art der Abwesenheit - nur ausgeben, wer Abwesenheiten der Person sehen darf. */
  category?: string;
};

const spanText = (w: Range) => (w.end - w.start >= 1439 ? "ganztags" : clock(w.start) + "–" + clock(w.end));

/** Alle Hindernisse fuer eine Einteilung; leer bedeutet: moeglich. */
export function assignmentObstacles(data: AssignmentData, shift: PlannedShift, userId: string): Obstacle[] {
  const member = data.members.get(userId);
  if (!member?.isActive) return [{ kind: "person", text: "Mitarbeiter ist nicht aktiv.", short: "nicht aktiv" }];
  const problems: Obstacle[] = [];
  if (shift.schedule.branchId) {
    const branch = data.branches.get(shift.schedule.branchId);
    if (!branch?.isActive) problems.push({ kind: "person", text: "Standort ist nicht aktiv.", short: "Standort ist nicht aktiv" });
    if (branch?.positions.length && !branch.positions.some((p) => norm(p) === norm(member.position ?? ""))) problems.push({ kind: "person", text: "Tätigkeit passt nicht zum Standort.", short: "Tätigkeit passt nicht zum Standort" });
  }
  if (shift.divisionId) {
    const division = data.divisions.get(shift.divisionId);
    if (division && !division.isSystem && division.members.length && !division.members.some((m) => m.userId === userId)) problems.push({ kind: "person", text: "Mitarbeiter gehört nicht zum Arbeitsbereich.", short: "gehört nicht zum Arbeitsbereich" });
  }
  const missing = shift.requiredQualifications.filter((q) => !satisfies(q, member.qualifications));
  if (missing.length) problems.push({ kind: "person", text: `Erforderliche Qualifikation fehlt: ${missing.join(", ")}.`, short: `Qualifikation fehlt: ${missing.join(", ")}` });
  const range = shiftRange(shift), lastDate = lastShiftDate(shift);
  // Der Grund bleibt Personaldaten; fuer die Planung genuegt "nicht verfuegbar".
  const absence = data.absences.find((x) => x.userId === userId && x.from <= lastDate && x.to >= range.date);
  if (absence) problems.push({ kind: "absent", text: "Mitarbeiter ist zu diesem Zeitpunkt nicht verfügbar.", short: "abwesend", category: absence.category });
  if (data.bookings.some((b) => b.userId === userId && b.shiftId !== shift.id && overlaps(range, b))) problems.push({ kind: "busy", text: "Zeitliche Überschneidung mit einer anderen Schicht.", short: "hat zur selben Zeit eine andere Schicht" });
  const windows = data.windows.filter((w) => w.userId === userId);
  const off = windows.filter((w) => !w.available && overlaps(range, w)).sort((a, b) => a.start - b.start);
  if (off.length) problems.push({ kind: "away", text: "Als nicht verfügbar eingetragen.", short: `nicht verfügbar (${off.map(spanText).join(", ")})` });
  for (const day of [range.date, ...(lastDate !== range.date ? [lastDate] : [])]) {
    const start = Date.parse(day) / 60000, end = start + 1440;
    const segment = { start: Math.max(start, range.start), end: Math.min(end, range.end) };
    const available = windows.filter((w) => w.available && overlaps({ start, end }, w)).sort((a, b) => a.start - b.start);
    if (available.length) {
      let covered = segment.start;
      for (const w of available) if (w.start <= covered) covered = Math.max(covered, w.end);
      if (covered < segment.end) problems.push({ kind: "away", text: "Schicht liegt außerhalb der eingetragenen Verfügbarkeit.", short: `nur ${available.map(spanText).join(", ")} verfügbar` });
    }
  }
  return problems;
}

/** Hindernisse ohne Ruecksicht auf eine Zusage - fuer alles, was ohne Rueckfrage einteilt. */
export function assignmentProblems(data: AssignmentData, shift: PlannedShift, userId: string): string[] {
  return assignmentObstacles(data, shift, userId).map((o) => o.text);
}

/** Mit agreed (die Person hat zugesagt) zaehlt ihre eingetragene Verfuegbarkeit nicht als Hindernis. */
export async function checkAssignment(tx: Tx, shift: PlannedShift, userId: string, agreed = false): Promise<string[]> {
  return (await loadObstacles(tx, shift, userId)).filter((o) => !agreed || o.kind !== "away").map((o) => o.text);
}
export async function loadObstacles(tx: Tx, shift: PlannedShift, userId: string) {
  return assignmentObstacles(await loadAssignmentData(tx, shift.schedule.organizationId, [shift], [userId]), shift, userId);
}

/**
 * Eine Nachricht je Empfaenger: so sieht niemand, wer sonst noch benachrichtigt
 * wurde. teaser geht auch per Push und E-Mail hinaus; ohne Angabe der Text.
 * Bei Abwesenheiten den Grund dort weglassen. link fuehrt zu der Stelle, um die
 * es geht (sprungziele.ts), ohne Angabe zur Schicht oder zur Nachricht selbst.
 */
export async function notify(tx: Tx, organizationId: string, senderId: string, recipientIds: string[], subject: string, text: string, shiftId?: string, out: { teaser?: string; link?: string } = {}) {
  const ids = [...new Set(recipientIds)].filter(id => id !== senderId);
  for (const userId of ids) await tx.message.create({ data: { organizationId, senderId, subject, body: text, teaser: out.teaser ?? text, link: out.link ?? (shiftId ? sprungziel.schicht(shiftId) : null), shiftId, recipients: { create: [{ userId }] } } });
  return ids;
}

/** Betreff an alle, die eine angebotene Schicht uebernehmen koennten; beim Zurueckziehen findet er sie wieder. */
export const SWAP_OFFERED = "Schicht zu übernehmen";

/** Wer beim Besetzen zur Auswahl steht: Admins alle, Manager nur zugeordnete Personen mit "Einplanen". */
export function assignableUserIds(a: Access): string[] | null {
  if (a.isAdmin) return null;
  return [...a.staff].filter(([, s]) => s.rights.has("ASSIGN_SHIFTS")).map(([userId]) => userId);
}

/**
 * Teilt eine Person ein. agreed nur setzen, wenn sie selbst zugesagt hat - im
 * Dienstplan oder gegenueber der Planung. Traegt jemand anderes die Zusage ein,
 * steht das im Protokoll und in der Nachricht an die Person.
 * request nur bei einem eigenen Antrag der Person: confirmed erspart ihr die
 * Bestaetigung, und die Nachricht schickt, wer den Antrag entscheidet.
 */
export async function assign(tx: Tx, a: Access, shiftId: string, userId: string, agreed = false, request?: { confirmed: boolean }) {
  const shift = await tx.shift.findFirst({ where: { id: shiftId, deletedAt: null, schedule: { organizationId: a.orgId, deletedAt: null } }, include: shiftInclude });
  if (!shift) throw new ApiError("Schicht nicht gefunden.", 404);
  if (shift.bookings.some(b => b.userId === userId)) throw new ApiError("Bereits zugewiesen.", 409);
  if (shift.bookings.length >= shift.maxEmployees) throw new ApiError("Schicht ist bereits besetzt.", 409);
  const obstacles = await loadObstacles(tx, shift, userId), hard = obstacles.filter((o) => !agreed || o.kind !== "away");
  if (hard.length) throw new ApiError(hard.map((o) => o.text).join(" "), 409);
  const stepsIn = obstacles.length > 0;
  if (stepsIn) await tx.shiftOffer.updateMany({ where: { shiftId, userId }, data: { state: "ACCEPTED", answeredAt: new Date() } });
  else await tx.shiftOffer.updateMany({ where: { shiftId, userId, state: "OPEN" }, data: { state: "CLOSED" } });
  const booking = await tx.booking.create({ data: { shiftId, userId, bookedBy: a.userId, stepsIn, confirmedAt: request?.confirmed ? new Date() : null }, include: { user: { select: publicUser } } });
  await grantOwnBranch(tx, a.orgId, [userId], shift.schedule.branchId);
  if (stepsIn && userId !== a.userId) await audit(tx, a, "Zusage zum Einspringen eingetragen (" + shiftText(shift) + ")", booking.user);
  if (request) return { booking, shift };
  if (shift.schedule.isPublic && stepsIn) await notify(tx, a.orgId, a.userId, [userId], "Du springst ein", shiftText(shift) + ". " + fullName(a.member.user) + " hat deine Zusage eingetragen. Bitte bestätigen.", shiftId);
  else if (shift.schedule.isPublic) await notify(tx, a.orgId, a.userId, [userId], "Neue Schicht", shiftText(shift) + ". Bitte bestätigen.", shiftId);
  return { booking, shift };
}

/**
 * Hinfaellige Buchungen. hours sagt, ob die Stunden trotzdem zaehlen: Dafuer
 * gilt wie im Stundenkonto (balance.ts) der Tag, an dem der Dienst beginnt.
 * Ein Nachtdienst vor dem ersten Abwesenheitstag braucht also Ersatz, bleibt
 * der Person aber gutgeschrieben, solange ihn niemand uebernimmt.
 */
export type Ineffective = Map<string, { hours: boolean }>;

/** Nur die Buchungen, deren Stunden nicht zaehlen. */
export const withoutHours = (ineffective: Ineffective) => new Set([...ineffective].filter(([, x]) => !x.hours).map(([id]) => id));

/** Buchungen, bei denen sich eine genehmigte Abwesenheit mit einem Tag der Schicht ueberschneidet. */
export async function absentBookings(tx: Tx, orgId: string, bookings: { id: string; userId: string; shift: Parameters<typeof lastShiftDate>[0] }[]): Promise<Ineffective> {
  const result: Ineffective = new Map();
  if (!bookings.length) return result;
  const spans = bookings.map(b => ({ id: b.id, userId: b.userId, first: shiftRange(b.shift).date, last: lastShiftDate(b.shift) }));
  const dates = spans.flatMap(s => [s.first, s.last]).sort();
  const absences = (await tx.absence.findMany({ where: { userId: { in: [...new Set(spans.map(s => s.userId))] }, status: "APPROVED", category: { organizationId: orgId }, dateFrom: { lte: new Date(dates[dates.length - 1]) }, dateTo: { gte: new Date(dates[0]) } }, select: { userId: true, dateFrom: true, dateTo: true } }))
    .map(x => ({ userId: x.userId, from: x.dateFrom.toISOString().slice(0, 10), to: x.dateTo.toISOString().slice(0, 10) }));
  for (const s of spans) {
    const hit = absences.filter(x => x.userId === s.userId && x.from <= s.last && x.to >= s.first);
    if (hit.length) result.set(s.id, { hours: hit.every(x => x.from > s.first) });
  }
  return result;
}

/**
 * Buchungen, die nicht wirksam sind: Konto nicht mehr aktiv oder Abwesenheit.
 * Wer ausgeschieden ist, behaelt seine Schichten bis zum Deaktivieren. Bei
 * geloeschten Konten sind nur noch diese uebrig.
 */
export async function ineffectiveBookings(tx: Tx, orgId: string, shifts: ShiftWithRelations[]): Promise<Ineffective> {
  const bookings = shifts.flatMap(shift => shift.bookings.map(b => ({ id: b.id, userId: b.userId, shift })));
  if (!bookings.length) return new Map();
  const [inactive, result] = await Promise.all([
    tx.organizationMember.findMany({ where: { organizationId: orgId, userId: { in: [...new Set(bookings.map(b => b.userId))] }, isActive: false, deletedAt: null }, select: { userId: true, deactivatedAt: true } }),
    absentBookings(tx, orgId, bookings),
  ]);
  const goneSince = new Map(inactive.map(m => [m.userId, m.deactivatedAt ? localMinutes(m.deactivatedAt) : -Infinity]));
  for (const b of bookings) if (shiftRange(b.shift).start >= (goneSince.get(b.userId) ?? Infinity)) result.set(b.id, { hours: false });
  return result;
}

/** Plant an diesem Standort und sieht deshalb auch Ausfaelle anderer. */
export function planner(a: Access, branchId: string | null) {
  return can(a, "VIEW_SCHEDULE", branchId) && (a.isAdmin || a.role === "MANAGER");
}

/**
 * Schicht fuer die Ausgabe - nur die Felder, die die betrachtende Person
 * sehen darf. Namen anderer Eingeteilter nur mit "Dienstplan ansehen";
 * Bestaetigungs- und Verfuegbarkeitsstatus nur fuer die Planung und die eigene Person.
 */
export function shiftView(shift: ShiftWithRelations, a: Access, ineffective: Ineffective = new Map()) {
  const branchId = shift.schedule.branchId;
  const fullPlan = can(a, "VIEW_SCHEDULE", branchId);
  const plans = planner(a, branchId);
  const effective = shift.bookings.filter(b => !ineffective.has(b.id)).length;
  const range = shiftRange(shift);
  const branch = shift.schedule.branch;
  return {
    id: shift.id, scheduleId: shift.scheduleId, divisionId: shift.divisionId, dayOfWeek: shift.dayOfWeek,
    shiftFrom: shift.shiftFrom, shiftTo: shift.shiftTo, maxEmployees: shift.maxEmployees,
    pauseOption: shift.pauseOption, pauseValue: shift.pauseValue, title: shift.title, description: shift.description,
    requiredQualifications: shift.requiredQualifications, createdAt: shift.createdAt, deletedAt: shift.deletedAt,
    date: range.date, endsNextDay: minuteOfDay(shift.shiftFrom) + shiftMinutes(shift) > 1440, kind: shift.kind, creditMinutes: shift.creditMinutes,
    isPublic: shift.schedule.isPublic,
    branchId,
    branch: branch ? { id: branch.id, name: branch.name, address: branch.address, meetingPoint: branch.meetingPoint, notes: branch.notes } : null,
    division: shift.division ? { id: shift.division.id, title: shift.division.title, color: shift.division.color } : null,
    bookings: shift.bookings.filter(b => fullPlan || b.userId === a.userId).map(b => ({
      id: b.id, shiftId: b.shiftId, userId: b.userId, bookedAt: b.bookedAt, user: b.user,
      confirmedAt: plans || b.userId === a.userId ? b.confirmedAt : null,
      ...(plans || b.userId === a.userId ? { unavailable: ineffective.has(b.id), hoursCount: ineffective.get(b.id)?.hours ?? true, stepsIn: b.stepsIn } : {}),
    })),
    occupiedCount: shift.bookings.length,
    missing: Math.max(0, shift.maxEmployees - (plans ? effective : shift.bookings.length)),
    can: {
      edit: can(a, "EDIT_SHIFTS", branchId),
      handle: can(a, "HANDLE_REQUESTS", branchId),
      request: shift.schedule.isPublic && can(a, "REQUEST_SHIFTS", branchId),
    },
  };
}
export type ShiftView = ReturnType<typeof shiftView>;
