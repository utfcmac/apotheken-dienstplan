/** Ersatz bei Ausfall: betroffene Schichten, passende Personen, Anfragen und Zusagen. */
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { ApiError } from "./errors";
import { addDate, berlinDate, berlinTime, creditedMinutes, isoWeek, minuteOfDay, shiftMinutes, shiftRange, weekDays, weekdayOf } from "./berlin";
import { branchIds, canStaff, type Access } from "./access";
import type { CallContact } from "./contacts";
import { accounts, contractAt, contractInclude, contractsOf } from "./balance";
import { personIssues } from "./checks";
import { shiftsAround, toCheckShift } from "./plan-checks";
import { assign, assignableUserIds, assignmentObstacles, checkAssignment, ineffectiveBookings, loadAssignmentData, loadObstacles, notify, publicUser, shiftInclude, shiftText, withoutHours, type Obstacle, type ShiftWithRelations } from "./planning";
import { sprungziel } from "./sprungziele";

type Tx = Prisma.TransactionClient;

export const nowMinutes = () => Date.parse(berlinDate()) / 60000 + minuteOfDay(berlinTime());

/**
 * Schichten der naechsten vier Wochen, deren eingeteilte Person ausfaellt. Reicht
 * der Ausfall einer Person weiter, stehen auch ihre spaeteren Schichten dabei
 * (bis acht Wochen) - sonst muesste man fuer denselben Urlaub zweimal suchen.
 */
export async function outages(a: Access) {
  const ids = branchIds(a, "EDIT_SHIFTS");
  if (ids && !ids.length) return [];
  const today = berlinDate(), near = addDate(today, 27), far = addDate(today, 55), now = nowMinutes();
  const weeks = [...new Map(Array.from({ length: 10 }, (_, i) => isoWeek(addDate(today, i * 7 - 1))).map((w) => [w.year + "-" + w.weekNumber, w])).values()];
  const shifts = await db.shift.findMany({
    where: { deletedAt: null, bookings: { some: {} }, schedule: { organizationId: a.orgId, deletedAt: null, branchId: ids ? { in: ids } : { not: null }, OR: weeks.map((w) => ({ year: w.year, weekNumber: w.weekNumber })) } },
    include: { ...shiftInclude, offers: { include: { user: { select: publicUser } }, orderBy: { createdAt: "asc" } } },
  });
  const upcoming = shifts.filter((s) => { const r = shiftRange(s); return r.end > now && r.date <= far; });
  const gone = await ineffectiveBookings(db, a.orgId, upcoming);
  const hit = upcoming.map((s) => ({ s, r: shiftRange(s), absent: s.bookings.filter((b) => gone.has(b.id)) })).filter((x) => x.absent.length);
  const soon = new Set(hit.filter((x) => x.r.date <= near).flatMap((x) => x.absent.map((b) => b.userId)));
  return hit
    .filter((x) => x.absent.some((b) => soon.has(b.userId)))
    .sort((x, y) => x.r.start - y.r.start)
    .map(({ s, r, absent }) => ({
      shiftId: s.id, date: r.date, shiftFrom: s.shiftFrom, shiftTo: s.shiftTo, title: s.title, isPublic: s.schedule.isPublic, year: s.schedule.year, weekNumber: s.schedule.weekNumber,
      branch: { id: s.schedule.branch!.id, name: s.schedule.branch!.name },
      requiredQualifications: s.requiredQualifications,
      absent: absent.map((b) => b.user.firstName + " " + b.user.lastName), absentIds: absent.map((b) => b.userId),
      offers: s.offers.map((o) => ({ id: o.id, state: o.state, name: o.user.firstName + " " + o.user.lastName })),
    }));
}

async function planShift(tx: Tx, a: Access, id: string) {
  const shift = await tx.shift.findFirst({ where: { id, deletedAt: null, schedule: { organizationId: a.orgId, deletedAt: null } }, include: shiftInclude });
  const ids = branchIds(a, "EDIT_SHIFTS");
  if (!shift || (ids && !ids.includes(shift.schedule.branchId ?? ""))) throw new ApiError("Schicht nicht gefunden.", 404);
  if (shiftRange(shift).end <= nowMinutes()) throw new ApiError("Diese Schicht ist bereits vorbei.", 409);
  return shift;
}

/** Hinfaellige Buchungen, die ein Ersatz abloest; null, wenn kein Platz frei ist. */
function placeIn(shift: ShiftWithRelations, gone: Pick<ReadonlySet<string>, "has">): { replace: string | null } | null {
  if (shift.bookings.length < shift.maxEmployees) return { replace: null };
  const booking = shift.bookings.find((b) => gone.has(b.id));
  return booking ? { replace: booking.id } : null;
}
async function freePlace(tx: Tx, orgId: string, shift: ShiftWithRelations) {
  return placeIn(shift, await ineffectiveBookings(tx, orgId, [shift]));
}

/** Gesperrt, auch wenn die Person zusagt. */
const isBlocked = (obstacles: Obstacle[]) => obstacles.some((o) => o.kind !== "away");
const reasons = (list: string[]) => [...new Set(list)].join(", ");

/**
 * Wer welche dieser Schichten uebernehmen kann - einmal geladen fuer alle.
 * away nennt, warum jemand eigentlich nicht da ist; blocked, wer trotz Zusage
 * nicht geht. Die Art einer Abwesenheit steht nur dabei, wer sie sehen darf.
 */
async function suitable(a: Access, shifts: ShiftWithRelations[]) {
  const allowed = assignableUserIds(a), today = berlinDate();
  const members = await db.organizationMember.findMany({
    where: { organizationId: a.orgId, isActive: true, isActivated: true, ...(allowed ? { userId: { in: allowed } } : {}) },
    include: { ...contractInclude, user: { select: { ...publicUser, mobile: true, phone: true } } },
  });
  // Nummern sieht nur, wer auch das Personalprofil sieht. Weitere Angaben (Notfallkontakte) gehoeren nie hierher.
  const contactOf = (m: (typeof members)[number]): CallContact | null => m.userId !== a.userId && canStaff(a, "VIEW_PROFILE", m.userId)
    ? { firstName: m.user.firstName, mobile: m.user.mobile, phone: m.user.phone } : null;
  const known = await loadAssignmentData(db, a.orgId, shifts, members.map((m) => m.userId));
  const checkedMembers = new Map(shifts.map((s) => [s.id, members.filter((m) => !s.bookings.some((b) => b.userId === m.userId)).map((m) => ({ m, obstacles: assignmentObstacles(known, s, m.userId) }))]));
  const fits = new Map([...checkedMembers].map(([id, list]) => [id, list.filter((x) => !isBlocked(x.obstacles))]));
  const people = [...new Set([...fits.values()].flat().map((x) => x.m))];
  const mayHours = people.filter((m) => a.isAdmin || canStaff(a, "VIEW_HOURS", m.userId) || canStaff(a, "EDIT_PROFILE", m.userId));
  const weeks = new Map(shifts.map((s) => [s.schedule.year + "-" + s.schedule.weekNumber, { organizationId: a.orgId, branchId: s.schedule.branchId, year: s.schedule.year, weekNumber: s.schedule.weekNumber }]));
  const [konten, offers, ...around] = await Promise.all([
    accounts(a.orgId, mayHours, today.slice(0, 8) + "01", today),
    db.shiftOffer.findMany({ where: { shiftId: { in: shifts.map((s) => s.id) } }, select: { shiftId: true, userId: true, state: true } }),
    ...[...weeks].map(async ([key, plan]) => {
      const rows = people.length ? await shiftsAround(db, plan, people.map((m) => m.userId)) : [], gone = withoutHours(await ineffectiveBookings(db, a.orgId, rows));
      return { key, shifts: rows.map((s) => toCheckShift(s)), effective: rows.map((s) => toCheckShift(s, gone)) };
    }),
  ]);
  const checked = new Map(around.map((w) => [w.key, w]));
  return new Map(shifts.map((shift) => {
    const range = shiftRange(shift), dates = weekDays(shift.schedule.year, shift.schedule.weekNumber), { shifts: week, effective } = checked.get(shift.schedule.year + "-" + shift.schedule.weekNumber)!;
    const able = fits.get(shift.id)!.map(({ m, obstacles }) => {
      const own = week.filter((s) => s.userIds.includes(m.userId));
      return {
        userId: m.userId, name: m.user.firstName + " " + m.user.lastName, position: m.position,
        dayOff: !contractAt(contractsOf(m), range.date).workDays.includes(weekdayOf(range.date)),
        warnings: personIssues({ userId: m.userId, name: "", weeklyMinutes: null }, [...own, { ...toCheckShift(shift), userIds: [m.userId] }], dates).filter((i) => i.kind !== "break").map((i) => i.text.replace(/^: /, "")),
        plannedMinutes: effective.filter((s) => s.userIds.includes(m.userId) && dates.includes(s.date)).reduce((sum, s) => sum + creditedMinutes(s), 0),
        balanceMinutes: konten.get(m.userId)?.balance ?? null,
        offer: offers.find((o) => o.shiftId === shift.id && o.userId === m.userId)?.state ?? null,
        away: reasons(obstacles.map((o) => o.short)) || null,
        contact: contactOf(m),
      };
    });
    const blocked = checkedMembers.get(shift.id)!.filter((x) => isBlocked(x.obstacles)).map(({ m, obstacles }) => {
      const hard = obstacles.filter((o) => o.kind !== "away"), mayAbsence = canStaff(a, "MANAGE_ABSENCES", m.userId);
      return {
        userId: m.userId, name: m.user.firstName + " " + m.user.lastName, position: m.position,
        reason: reasons(hard.map((o) => (o.category && mayAbsence ? o.short + " (" + o.category + ")" : o.short))),
        kinds: hard.map((o) => o.kind),
        // Wer nur zur selben Zeit arbeitet, kann vielleicht tauschen. Abwesende und fachlich Unpassende spricht man nicht an.
        reachable: hard.every((o) => o.kind === "busy"),
        contact: hard.every((o) => o.kind === "busy") ? contactOf(m) : null,
      };
    });
    return [shift.id, { able, blocked }];
  }));
}

/**
 * Passende Personen: zuerst ohne Bedenken, dann nach niedrigstem Stundenkonto.
 * Getrennt davon, wer eigentlich nicht da ist (fragbar) und wer nicht geht (mit Grund).
 */
export async function candidates(a: Access, shiftId: string) {
  const shift = await planShift(db, a, shiftId);
  const { able: people, blocked } = (await suitable(a, [shift])).get(shift.id)!;
  const rank = (p: (typeof people)[number]) => (p.warnings.length ? 2 : 0) + (p.dayOff ? 1 : 0);
  people.sort((x, y) => rank(x) - rank(y) || (x.balanceMinutes ?? 0) - (y.balanceMinutes ?? 0) || x.plannedMinutes - y.plannedMinutes || x.name.localeCompare(y.name, "de"));
  return { isPublic: shift.schedule.isPublic, open: !!await freePlace(db, a.orgId, shift), text: shiftText(shift),
    candidates: people.filter((p) => !p.away), away: people.filter((p) => p.away),
    // Wer vielleicht tauschen kann, zuerst, dann wer fachlich passt, aber abwesend ist.
    blocked: blocked.map(({ kinds, ...p }) => ({ ...p, absent: kinds.includes("absent"), unfit: kinds.includes("person") }))
      .sort((x, y) => Number(y.reachable) - Number(x.reachable) || Number(x.unfit) - Number(y.unfit) || x.name.localeCompare(y.name, "de")).map(({ unfit: _unfit, reachable: _reachable, ...p }) => { void _unfit; void _reachable; return p; }),
  };
}

/** Kommende Schichten aus der Auswahl, die man planen darf; andere fallen ohne Hinweis heraus. */
async function planShifts(tx: Tx, a: Access, shiftIds: string[]) {
  const ids = branchIds(a, "EDIT_SHIFTS");
  const found = await tx.shift.findMany({ where: { id: { in: shiftIds }, deletedAt: null, schedule: { organizationId: a.orgId, deletedAt: null, ...(ids ? { branchId: { in: ids } } : {}) } }, include: shiftInclude });
  const shifts = found.filter((s) => shiftRange(s).end > nowMinutes()).sort((x, y) => shiftRange(x).start - shiftRange(y).start);
  if (!shifts.length) throw new ApiError("Keine kommende Schicht gefunden.", 404);
  return shifts;
}

/** Ersatz fuer mehrere Schichten, z. B. einen ganzen Urlaub: wer die meisten ohne Bedenken uebernehmen kann, steht oben. */
export async function candidatesForAll(a: Access, shiftIds: string[]) {
  const shifts = await planShifts(db, a, shiftIds);
  const [fits, gone] = await Promise.all([suitable(a, shifts), ineffectiveBookings(db, a.orgId, shifts)]);
  type Fit = { shiftId: string; dayOff: boolean; warnings: string[]; offer: string | null; away: string | null };
  const people = new Map<string, { userId: string; name: string; position: string | null; balanceMinutes: number | null; contact: CallContact | null; shifts: Fit[] }>();
  const open = shifts.filter((s) => placeIn(s, gone));
  for (const s of open) for (const { userId, name, position, balanceMinutes, contact, dayOff, warnings, offer, away } of fits.get(s.id)!.able) {
    if (!people.has(userId)) people.set(userId, { userId, name, position, balanceMinutes, contact, shifts: [] });
    people.get(userId)!.shifts.push({ shiftId: s.id, dayOff, warnings, offer, away });
  }
  const there = (p: { shifts: Fit[] }) => p.shifts.filter((s) => !s.away).length;
  const easy = (p: { shifts: Fit[] }) => p.shifts.filter((s) => !s.away && !s.warnings.length && !s.dayOff).length;
  return {
    shifts: shifts.map((s) => ({ shiftId: s.id, date: shiftRange(s).date, shiftFrom: s.shiftFrom, shiftTo: s.shiftTo, title: s.title, branch: s.schedule.branch?.name ?? null, isPublic: s.schedule.isPublic, open: open.includes(s) })),
    people: [...people.values()].sort((x, y) => easy(y) - easy(x) || there(y) - there(x) || y.shifts.length - x.shifts.length || (x.balanceMinutes ?? 0) - (y.balanceMinutes ?? 0) || x.name.localeCompare(y.name, "de")),
  };
}

/** Setzt die Person ein und loest dabei gegebenenfalls die hinfaellige Buchung ab. agreed wie bei assign. */
async function fill(tx: Tx, a: Access, shift: ShiftWithRelations, userId: string, agreed = false) {
  const free = await freePlace(tx, a.orgId, shift);
  if (!free) throw new ApiError("Die Schicht ist inzwischen besetzt.", 409);
  if (free.replace) {
    // Erst pruefen, dann abloesen: Scheitert die Einteilung, soll die alte Buchung stehen bleiben.
    const problems = shift.bookings.some((b) => b.userId === userId) ? ["Bereits zugewiesen."] : await checkAssignment(tx, shift, userId, agreed);
    if (problems.length) throw new ApiError(problems.join(" "), 409);
    await tx.booking.delete({ where: { id: free.replace } });
  }
  return assign(tx, a, shift.id, userId, agreed);
}

/** Einteilung aus der automatischen Planung; in vergangenen Schichten bleibt stehen, wer ausgefallen ist. */
export async function fillPlace(tx: Tx, a: Access, shiftId: string, userId: string) {
  const shift = await tx.shift.findFirst({ where: { id: shiftId, deletedAt: null, schedule: { organizationId: a.orgId, deletedAt: null } }, include: shiftInclude });
  if (!shift) throw new ApiError("Schicht nicht gefunden.", 404);
  return shiftRange(shift).end <= nowMinutes() ? assign(tx, a, shiftId, userId) : fill(tx, a, shift, userId);
}

/** Offene Anfragen schliessen, sobald kein Platz mehr frei ist. */
export async function closeIfFull(tx: Tx, a: Access, shiftId: string) {
  const shift = await tx.shift.findUniqueOrThrow({ where: { id: shiftId }, include: shiftInclude });
  if (await freePlace(tx, a.orgId, shift)) return [];
  const open = await tx.shiftOffer.findMany({ where: { shiftId, state: "OPEN" }, select: { userId: true } });
  await tx.shiftOffer.updateMany({ where: { shiftId, state: "OPEN" }, data: { state: "CLOSED" } });
  await notify(tx, a.orgId, a.userId, open.map((o) => o.userId), "Schicht ist vergeben", shiftText(shift) + " ist inzwischen besetzt. Danke fürs Prüfen.", shiftId, { link: sprungziel.woche(shift.schedule, shiftRange(shift).date) });
  return open.map((o) => o.userId);
}

/** Direkt einteilen; mit agreed nach einer Zusage, die die Planung entgegengenommen hat. */
export async function replaceNow(tx: Tx, a: Access, shiftId: string, userId: string, agreed = false) {
  const shift = await planShift(tx, a, shiftId), allowed = assignableUserIds(a);
  if (allowed && !allowed.includes(userId)) throw new ApiError("Diese Person ist dir nicht zum Einplanen zugeordnet.", 403);
  await fill(tx, a, shift, userId, agreed);
  return { branchId: shift.schedule.branchId, affected: [userId, ...await closeIfFull(tx, a, shiftId)] };
}

/**
 * Legt Anfragen an: jede Person nur fuer Schichten, die sie uebernehmen kann, mit
 * away auch zu Zeiten, zu denen sie eigentlich nicht da ist. Liefert je Person
 * die neu gefragten Schichten.
 */
async function createOffers(tx: Tx, a: Access, shifts: ShiftWithRelations[], userIds: string[], away: boolean) {
  const allowed = assignableUserIds(a), asked = new Map<string, ShiftWithRelations[]>();
  if (userIds.some((u) => allowed && !allowed.includes(u))) throw new ApiError("Diese Person ist dir nicht zum Einplanen zugeordnet.", 403);
  const known = await loadAssignmentData(tx, a.orgId, shifts, userIds);
  const old = new Map((await tx.shiftOffer.findMany({ where: { shiftId: { in: shifts.map((s) => s.id) }, userId: { in: userIds } } })).map((o) => [o.shiftId + o.userId, o]));
  const fresh: { shiftId: string; userId: string; askedBy: string }[] = [], again: string[] = [];
  for (const userId of new Set(userIds)) for (const shift of shifts) {
    if (shift.bookings.some((b) => b.userId === userId)) continue;
    const obstacles = assignmentObstacles(known, shift, userId);
    if (away ? isBlocked(obstacles) : obstacles.length) continue;
    const before = old.get(shift.id + userId);
    // Wer abgesagt hat, wird nicht noch einmal gefragt.
    if (before?.state === "OPEN" || before?.state === "DECLINED") continue;
    if (before) again.push(before.id); else fresh.push({ shiftId: shift.id, userId, askedBy: a.userId });
    asked.set(userId, [...(asked.get(userId) ?? []), shift]);
  }
  await tx.shiftOffer.createMany({ data: fresh });
  await tx.shiftOffer.updateMany({ where: { id: { in: again } }, data: { state: "OPEN", askedBy: a.userId, createdAt: new Date(), answeredAt: null } });
  return asked;
}
const ASK = "Kannst du einspringen?", FIRST_WINS = "Bitte im Dienstplan antworten – die erste Zusage gilt.";

export async function ask(tx: Tx, a: Access, shiftId: string, userIds: string[]) {
  const shift = await planShift(tx, a, shiftId);
  if (!shift.schedule.isPublic) throw new ApiError("Der Plan ist noch ein Entwurf. Bitte erst veröffentlichen oder direkt einteilen.", 409);
  if (!await freePlace(tx, a.orgId, shift)) throw new ApiError("Die Schicht ist inzwischen besetzt.", 409);
  const asked = [...(await createOffers(tx, a, [shift], userIds, true)).keys()];
  await notify(tx, a.orgId, a.userId, asked, ASK, shiftText(shift) + ". " + FIRST_WINS, shiftId);
  return { branchId: shift.schedule.branchId, affected: asked };
}

/** Mehrere Schichten auf einmal anfragen. Besetzte Schichten und Entwuerfe bleiben aussen vor; jede Person bekommt nur eine Nachricht. */
export async function askForAll(tx: Tx, a: Access, shiftIds: string[], userIds: string[], away: boolean) {
  const all = await planShifts(tx, a, shiftIds), gone = await ineffectiveBookings(tx, a.orgId, all);
  const open = all.filter((s) => placeIn(s, gone)), shifts = open.filter((s) => s.schedule.isPublic);
  if (!open.length) throw new ApiError("Diese Schichten sind inzwischen besetzt.", 409);
  if (!shifts.length) throw new ApiError("Der Plan ist noch ein Entwurf. Bitte erst veröffentlichen oder direkt einteilen.", 409);
  const asked = await createOffers(tx, a, shifts, userIds, away);
  for (const [userId, own] of asked) {
    if (own.length === 1) { await notify(tx, a.orgId, a.userId, [userId], ASK, shiftText(own[0]) + ". " + FIRST_WINS, own[0].id); continue; }
    const [from, to] = [own[0], own[own.length - 1]].map((s) => shiftText(s).split(", ")[1]);
    await notify(tx, a.orgId, a.userId, [userId], ASK, `Es geht um ${own.length} Schichten:\n${own.map(shiftText).join("\n")}\n\nDu kannst jede einzeln zusagen oder absagen. ${FIRST_WINS}`, undefined,
      { teaser: `${own.length} Schichten${from === to ? " am " + from : ` zwischen ${from} und ${to}`} ${FIRST_WINS}`, link: sprungziel.einspringen });
  }
  const hit = new Set([...asked.values()].flat());
  return { people: [...asked.keys()], shifts: hit.size, branchIds: [...new Set([...hit].map((s) => s.schedule.branchId))] };
}

/** Warum eine Zusage nicht mehr geht, an die gefragte Person selbst gerichtet. */
const OWN_TEXT: Record<Exclude<Obstacle["kind"], "away">, string> = {
  absent: "Du bist an diesem Tag als abwesend eingetragen.",
  busy: "Du hast zu dieser Zeit schon eine andere Schicht.",
  person: "Diese Schicht passt nicht mehr zu deinen hinterlegten Angaben. Bitte sprich die Leitung an.",
};

/**
 * Offene Anfragen an die angemeldete Person. Was sie nicht mehr zusagen kann,
 * etwa nach einer Krankmeldung, fehlt. hint erinnert an die eigene Angabe,
 * wenn sie zu dieser Zeit eigentlich nicht da ist.
 */
export async function ownOffers(a: Access) {
  const offers = await db.shiftOffer.findMany({ where: { userId: a.userId, state: "OPEN", shift: { deletedAt: null, schedule: { organizationId: a.orgId, deletedAt: null, isPublic: true } } }, include: { shift: { include: shiftInclude } } });
  const coming = offers.map((o) => ({ o, r: shiftRange(o.shift) })).filter(({ r }) => r.start > nowMinutes()).sort((x, y) => x.r.start - y.r.start);
  if (!coming.length) return [];
  const known = await loadAssignmentData(db, a.orgId, coming.map(({ o }) => o.shift), [a.userId]);
  return coming.map((x) => ({ ...x, obstacles: assignmentObstacles(known, x.o.shift, a.userId) })).filter((x) => !isBlocked(x.obstacles))
    .map(({ o, r, obstacles }) => ({ id: o.id, shiftId: o.shiftId, hint: obstacles.length ? `Deine Angabe für diesen Tag: ${reasons(obstacles.map((x) => x.short))}.` : null, date: r.date, endsNextDay: minuteOfDay(o.shift.shiftFrom) + shiftMinutes(o.shift) > 1440, shiftFrom: o.shift.shiftFrom, shiftTo: o.shift.shiftTo, title: o.shift.title, kind: o.shift.kind, branch: o.shift.schedule.branch && { name: o.shift.schedule.branch.name, address: o.shift.schedule.branch.address } }));
}

/** Antwort auf eine Anfrage. Die Zusage teilt sofort ein - die Planung hat die Person ja gefragt. */
export async function answer(tx: Tx, a: Access, offerId: string, accept: boolean) {
  const offer = await tx.shiftOffer.findFirst({ where: { id: offerId, userId: a.userId, shift: { deletedAt: null, schedule: { organizationId: a.orgId, deletedAt: null, isPublic: true } } }, include: { shift: { include: shiftInclude } } });
  if (!offer) throw new ApiError("Anfrage nicht gefunden.", 404);
  if (offer.state !== "OPEN") throw new ApiError(offer.state === "CLOSED" ? "Die Schicht ist inzwischen vergeben." : "Du hast bereits geantwortet.", 409);
  const { shift } = offer, name = a.member.user.firstName + " " + a.member.user.lastName;
  if (accept) {
    if (shiftRange(shift).start <= nowMinutes()) throw new ApiError("Diese Schicht hat bereits begonnen.", 409);
    const problems = (await loadObstacles(tx, shift, a.userId)).flatMap((o) => (o.kind === "away" ? [] : [OWN_TEXT[o.kind]]));
    if (problems.length) throw new ApiError([...new Set(problems)].join(" "), 409);
    const { booking } = await fill(tx, a, shift, a.userId, true);
    await tx.booking.update({ where: { id: booking.id }, data: { confirmedAt: new Date() } });
  }
  await tx.shiftOffer.update({ where: { id: offerId }, data: { state: accept ? "ACCEPTED" : "DECLINED", answeredAt: new Date() } });
  await notify(tx, a.orgId, a.userId, [offer.askedBy], accept ? "Zusage: " + name + " springt ein" : "Absage von " + name, shiftText(shift), shift.id, { link: sprungziel.planung(shift) });
  const closed = accept ? await closeIfFull(tx, a, shift.id) : [];
  return { branchId: shift.schedule.branchId, affected: [a.userId, offer.askedBy, ...closed] };
}
