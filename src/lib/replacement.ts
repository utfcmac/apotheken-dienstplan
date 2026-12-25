/** Ersatz bei Ausfall: betroffene Schichten, passende Personen, Anfragen und Zusagen. */
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { ApiError } from "./errors";
import { addDate, berlinDate, berlinTime, creditedMinutes, isoWeek, minuteOfDay, shiftMinutes, shiftRange, weekdayOf } from "./berlin";
import { branchIds, canStaff, type Access } from "./access";
import { accounts, contractAt, contractInclude, contractsOf } from "./balance";
import { personIssues } from "./checks";
import { shiftsAround, toCheckShift, weekDays } from "./plan-checks";
import { assign, assignableUserIds, assignmentProblems, checkAssignment, ineffectiveBookings, loadAssignmentData, notify, publicUser, shiftInclude, type ShiftWithRelations } from "./planning";

type Tx = Prisma.TransactionClient;

export const nowMinutes = () => Date.parse(berlinDate()) / 60000 + minuteOfDay(berlinTime());
export const shiftText = (s: { shiftFrom: string; shiftTo: string; dayOfWeek: number; schedule: { year: number; weekNumber: number; branch?: { name: string } | null } }) =>
  new Date(shiftRange(s).date + "T12:00:00Z").toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" }) + ", " + s.shiftFrom + "–" + s.shiftTo + (s.schedule.branch ? " · " + s.schedule.branch.name : "");

/** Schichten der naechsten vier Wochen, deren eingeteilte Person ausfaellt. */
export async function outages(a: Access) {
  const ids = branchIds(a, "EDIT_SHIFTS");
  if (ids && !ids.length) return [];
  const today = berlinDate(), until = addDate(today, 27), now = nowMinutes();
  const weeks = [...new Map(Array.from({ length: 6 }, (_, i) => isoWeek(addDate(today, i * 7 - 1))).map((w) => [w.year + "-" + w.weekNumber, w])).values()];
  const shifts = await db.shift.findMany({
    where: { deletedAt: null, bookings: { some: {} }, schedule: { organizationId: a.orgId, deletedAt: null, branchId: ids ? { in: ids } : { not: null }, OR: weeks.map((w) => ({ year: w.year, weekNumber: w.weekNumber })) } },
    include: { ...shiftInclude, offers: { include: { user: { select: publicUser } }, orderBy: { createdAt: "asc" } } },
  });
  const upcoming = shifts.filter((s) => { const r = shiftRange(s); return r.end > now && r.date <= until; });
  const gone = await ineffectiveBookings(db, a.orgId, upcoming);
  return upcoming
    .filter((s) => s.bookings.some((b) => gone.has(b.id)))
    .sort((x, y) => shiftRange(x).start - shiftRange(y).start)
    .map((s) => ({
      shiftId: s.id, date: shiftRange(s).date, shiftFrom: s.shiftFrom, shiftTo: s.shiftTo, title: s.title, isPublic: s.schedule.isPublic, year: s.schedule.year, weekNumber: s.schedule.weekNumber,
      branch: { id: s.schedule.branch!.id, name: s.schedule.branch!.name },
      requiredQualifications: s.requiredQualifications,
      absent: s.bookings.filter((b) => gone.has(b.id)).map((b) => b.user.firstName + " " + b.user.lastName),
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
async function freePlace(tx: Tx, orgId: string, shift: ShiftWithRelations): Promise<{ replace: string | null } | null> {
  if (shift.bookings.length < shift.maxEmployees) return { replace: null };
  const gone = await ineffectiveBookings(tx, orgId, [shift]);
  const booking = shift.bookings.find((b) => gone.has(b.id));
  return booking ? { replace: booking.id } : null;
}

/** Passende Personen: zuerst ohne Bedenken, dann nach niedrigstem Stundenkonto. */
export async function candidates(a: Access, shiftId: string) {
  const shift = await planShift(db, a, shiftId);
  const free = await freePlace(db, a.orgId, shift);
  const allowed = assignableUserIds(a);
  const members = await db.organizationMember.findMany({
    where: { organizationId: a.orgId, isActive: true, isActivated: true, userId: { ...(allowed ? { in: allowed } : {}), notIn: shift.bookings.map((b) => b.userId) } },
    include: { ...contractInclude, user: { select: publicUser } },
  });
  const known = await loadAssignmentData(db, a.orgId, [shift], members.map((m) => m.userId));
  const fitting = members.filter((m) => !assignmentProblems(known, shift, m.userId).length), ids = fitting.map((m) => m.userId);
  const range = shiftRange(shift), dates = weekDays(shift.schedule.year, shift.schedule.weekNumber), today = berlinDate();
  const plan = { organizationId: a.orgId, branchId: shift.schedule.branchId, year: shift.schedule.year, weekNumber: shift.schedule.weekNumber };
  const mayHours = new Set(ids.filter((u) => a.isAdmin || canStaff(a, "VIEW_HOURS", u) || canStaff(a, "EDIT_PROFILE", u)));
  const [around, konten, offers] = await Promise.all([
    ids.length ? shiftsAround(db, plan, ids) : [],
    accounts(a.orgId, fitting.filter((m) => mayHours.has(m.userId)), today.slice(0, 8) + "01", today),
    db.shiftOffer.findMany({ where: { shiftId }, select: { userId: true, state: true } }),
  ]);
  const checked = around.map((s) => toCheckShift(s));
  const people = fitting.map((m) => {
    const contract = contractAt(contractsOf(m), range.date), own = checked.filter((s) => s.userIds.includes(m.userId));
    const issues = personIssues({ userId: m.userId, name: "", weeklyMinutes: null }, [...own, { ...toCheckShift(shift), userIds: [m.userId] }], dates).filter((i) => i.kind !== "break").map((i) => i.text.replace(/^: /, ""));
    const planned = own.filter((s) => dates.includes(s.date)).reduce((sum, s) => sum + creditedMinutes(s), 0);
    return {
      userId: m.userId, name: m.user.firstName + " " + m.user.lastName, position: m.position,
      dayOff: !contract.workDays.includes(weekdayOf(range.date)),
      warnings: issues, plannedMinutes: planned,
      balanceMinutes: konten.get(m.userId)?.balance ?? null,
      offer: offers.find((o) => o.userId === m.userId)?.state ?? null,
    };
  });
  const rank = (p: (typeof people)[number]) => (p.warnings.length ? 2 : 0) + (p.dayOff ? 1 : 0);
  people.sort((x, y) => rank(x) - rank(y) || (x.balanceMinutes ?? 0) - (y.balanceMinutes ?? 0) || x.plannedMinutes - y.plannedMinutes || x.name.localeCompare(y.name, "de"));
  return { isPublic: shift.schedule.isPublic, open: !!free, text: shiftText(shift), candidates: people };
}

/** Setzt die Person ein und loest dabei gegebenenfalls die hinfaellige Buchung ab. */
async function fill(tx: Tx, a: Access, shift: ShiftWithRelations, userId: string) {
  const free = await freePlace(tx, a.orgId, shift);
  if (!free) throw new ApiError("Die Schicht ist inzwischen besetzt.", 409);
  if (free.replace) await tx.booking.delete({ where: { id: free.replace } });
  return assign(tx, a, shift.id, userId);
}

/** Offene Anfragen schliessen, sobald kein Platz mehr frei ist. */
async function closeIfFull(tx: Tx, a: Access, shiftId: string) {
  const shift = await tx.shift.findUniqueOrThrow({ where: { id: shiftId }, include: shiftInclude });
  if (await freePlace(tx, a.orgId, shift)) return [];
  const open = await tx.shiftOffer.findMany({ where: { shiftId, state: "OPEN" }, select: { userId: true } });
  await tx.shiftOffer.updateMany({ where: { shiftId, state: "OPEN" }, data: { state: "CLOSED" } });
  await notify(tx, a.orgId, a.userId, open.map((o) => o.userId), "Schicht ist vergeben", shiftText(shift) + " ist inzwischen besetzt. Danke fürs Prüfen.", shiftId);
  return open.map((o) => o.userId);
}

export async function replaceNow(tx: Tx, a: Access, shiftId: string, userId: string) {
  const shift = await planShift(tx, a, shiftId), allowed = assignableUserIds(a);
  if (allowed && !allowed.includes(userId)) throw new ApiError("Diese Person ist dir nicht zum Einplanen zugeordnet.", 403);
  await fill(tx, a, shift, userId);
  return { branchId: shift.schedule.branchId, affected: [userId, ...await closeIfFull(tx, a, shiftId)] };
}

export async function ask(tx: Tx, a: Access, shiftId: string, userIds: string[]) {
  const shift = await planShift(tx, a, shiftId), allowed = assignableUserIds(a);
  if (!shift.schedule.isPublic) throw new ApiError("Der Plan ist noch ein Entwurf. Bitte erst veröffentlichen oder direkt einteilen.", 409);
  if (userIds.some((u) => allowed && !allowed.includes(u))) throw new ApiError("Diese Person ist dir nicht zum Einplanen zugeordnet.", 403);
  if (!await freePlace(tx, a.orgId, shift)) throw new ApiError("Die Schicht ist inzwischen besetzt.", 409);
  const known = await loadAssignmentData(tx, a.orgId, [shift], userIds), asked: string[] = [];
  for (const userId of userIds) {
    if (shift.bookings.some((b) => b.userId === userId) || assignmentProblems(known, shift, userId).length) continue;
    const old = await tx.shiftOffer.findUnique({ where: { shiftId_userId: { shiftId, userId } } });
    // Wer abgesagt hat, wird nicht noch einmal gefragt.
    if (old?.state === "OPEN" || old?.state === "DECLINED") continue;
    await tx.shiftOffer.upsert({ where: { shiftId_userId: { shiftId, userId } }, create: { shiftId, userId, askedBy: a.userId }, update: { state: "OPEN", askedBy: a.userId, createdAt: new Date(), answeredAt: null } });
    asked.push(userId);
  }
  await notify(tx, a.orgId, a.userId, asked, "Kannst du einspringen?", shiftText(shift) + ". Bitte im Dienstplan antworten – die erste Zusage gilt.", shiftId);
  return { branchId: shift.schedule.branchId, affected: asked };
}

/** Offene Anfragen an die angemeldete Person. */
export async function ownOffers(a: Access) {
  const offers = await db.shiftOffer.findMany({ where: { userId: a.userId, state: "OPEN", shift: { deletedAt: null, schedule: { organizationId: a.orgId, deletedAt: null, isPublic: true } } }, include: { shift: { include: shiftInclude } } });
  return offers.map((o) => ({ o, r: shiftRange(o.shift) })).filter(({ r }) => r.start > nowMinutes()).sort((x, y) => x.r.start - y.r.start)
    .map(({ o, r }) => ({ id: o.id, date: r.date, endsNextDay: minuteOfDay(o.shift.shiftFrom) + shiftMinutes(o.shift) > 1440, shiftFrom: o.shift.shiftFrom, shiftTo: o.shift.shiftTo, title: o.shift.title, kind: o.shift.kind, branch: o.shift.schedule.branch && { name: o.shift.schedule.branch.name, address: o.shift.schedule.branch.address } }));
}

/** Antwort auf eine Anfrage. Die Zusage teilt sofort ein - die Planung hat die Person ja gefragt. */
export async function answer(tx: Tx, a: Access, offerId: string, accept: boolean) {
  const offer = await tx.shiftOffer.findFirst({ where: { id: offerId, userId: a.userId, shift: { deletedAt: null, schedule: { organizationId: a.orgId, deletedAt: null, isPublic: true } } }, include: { shift: { include: shiftInclude } } });
  if (!offer) throw new ApiError("Anfrage nicht gefunden.", 404);
  if (offer.state !== "OPEN") throw new ApiError(offer.state === "CLOSED" ? "Die Schicht ist inzwischen vergeben." : "Du hast bereits geantwortet.", 409);
  const { shift } = offer, name = a.member.user.firstName + " " + a.member.user.lastName;
  if (accept) {
    if (shiftRange(shift).start <= nowMinutes()) throw new ApiError("Diese Schicht hat bereits begonnen.", 409);
    const problems = await checkAssignment(tx, shift, a.userId);
    if (problems.length) throw new ApiError(problems.join(" "), 409);
    const { booking } = await fill(tx, a, shift, a.userId);
    await tx.booking.update({ where: { id: booking.id }, data: { confirmedAt: new Date() } });
  }
  await tx.shiftOffer.update({ where: { id: offerId }, data: { state: accept ? "ACCEPTED" : "DECLINED", answeredAt: new Date() } });
  await notify(tx, a.orgId, a.userId, [offer.askedBy], accept ? "Zusage: " + name + " springt ein" : "Absage von " + name, shiftText(shift), shift.id);
  const closed = accept ? await closeIfFull(tx, a, shift.id) : [];
  return { branchId: shift.schedule.branchId, affected: [a.userId, offer.askedBy, ...closed] };
}
