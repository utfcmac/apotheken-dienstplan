/**
 * Konto endgueltig loeschen.
 *
 * Vergangene Schichten und Arbeitszeiten wandern zu einem neuen Platzhalter
 * ("Gelöschtes Konto"), danach verschwindet die Mitgliedschaft und mit ihr das
 * Benutzerkonto. Was hier nicht ausdruecklich umgehaengt wird, ist also weg.
 * Neue Tabellen oder Freitexte mit Bezug zu Personen hier ergaenzen; der Test
 * tests/erase.ts sucht danach in der ganzen Datenbank.
 */
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { requireAdmin, requireManageAccount, type Access } from "./access";
import { audit, fullName } from "./audit";
import { berlinDate, berlinTime, localMinutes, shiftRange } from "./berlin";
import { ApiError } from "./errors";
import { absentBookings, withoutHours } from "./planning";
import { branchForTime, clockEnd } from "./time-service";

type Tx = Prisma.TransactionClient;

/** Name des Platzhalters */
const GHOST = { firstName: "Gelöschtes", lastName: "Konto" };
export const GHOST_NAME = fullName(GHOST);
/** Fuer Listen nach Nachnamen: ohne Vornamen steht der Platzhalter dort nicht als "Konto, Gelöschtes". */
export const GHOST_LIST_NAME = { firstName: "", lastName: GHOST_NAME };

/** Person, deren Konto die angemeldete Person loeschen darf: deaktiviert, weder Inhaber noch das eigene. */
async function target(tx: Tx, a: Access, memberId: string) {
  requireAdmin(a);
  const member = await tx.organizationMember.findFirst({ where: { id: memberId, organizationId: a.orgId, deletedAt: null }, include: { user: { select: { id: true, firstName: true, lastName: true, email: true, mobile: true } } } });
  if (!member) throw new ApiError("Nicht gefunden.", 404);
  if (member.userId === a.userId || member.role === "OWNER") throw new ApiError("Das eigene Konto und das Inhaberkonto lassen sich nicht löschen.");
  requireManageAccount(a, member);
  if (member.isActive) throw new ApiError("Bitte deaktiviere das Konto zuerst.", 409);
  return member;
}
type Target = Awaited<ReturnType<typeof target>>;

/**
 * Welche Schichten bleiben: die bis zum Deaktivieren, sofern die Person nicht
 * wegen einer Abwesenheit ausfiel. Der Grund verschwindet, der Platz ist dann
 * wie bisher unbesetzt.
 */
async function sortBookings(tx: Tx, member: Target) {
  const orgId = member.organizationId, end = localMinutes(member.deactivatedAt ?? new Date()), now = localMinutes();
  const bookings = await tx.booking.findMany({ where: { userId: member.userId, shift: { schedule: { organizationId: orgId } } }, include: { shift: { include: { schedule: true } } } });
  const absent = withoutHours(await absentBookings(tx, orgId, bookings));
  const stays = (b: (typeof bookings)[number]) => shiftRange(b.shift).start < end && !absent.has(b.id);
  return {
    kept: bookings.filter(stays),
    dropped: bookings.filter((b) => !stays(b)),
    /** Geleistet laut Plan */
    worked: bookings.filter((b) => stays(b) && b.shift.schedule.isPublic && !b.shift.deletedAt && !b.shift.schedule.deletedAt),
    coming: bookings.filter((b) => shiftRange(b.shift).start >= now && !b.shift.deletedAt && !b.shift.schedule.deletedAt),
  };
}

/** Schichten, die als geleistet gelten - fuer den Nachweis vor dem Loeschen. */
export const workedShifts = async (tx: Tx, a: Access, memberId: string) => (await sortBookings(tx, await target(tx, a, memberId))).worked;

/** Namen, unter denen die Person in Texten steht: der heutige und fruehere aus dem Protokoll. Getrennt davon die, die noch jemand im Betrieb traegt. */
async function knownNames(tx: Tx, member: Target) {
  const orgId = member.organizationId, id = member.userId;
  const [logged, others] = await Promise.all([
    tx.auditEntry.findMany({ where: { organizationId: orgId, OR: [{ actorId: id }, { subjectId: id }] }, select: { actor: true, actorId: true, subject: true, subjectId: true } }),
    tx.organizationMember.findMany({ where: { organizationId: orgId, userId: { not: id } }, select: { user: { select: { firstName: true, lastName: true } } } }),
  ]);
  const names = new Set([fullName(member.user), ...logged.flatMap((e) => [...(e.actorId === id ? [e.actor] : []), ...(e.subjectId === id && e.subject ? [e.subject] : [])])]);
  const taken = new Set(others.map((m) => fullName(m.user).toLowerCase()));
  return { own: [...names].filter((n) => !taken.has(n.toLowerCase())), shared: [...names].filter((n) => taken.has(n.toLowerCase())) };
}

const yearsLater = (date: string, years: number) => new Date(Date.UTC(Number(date.slice(0, 4)) + years, Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)))).toISOString().slice(0, 10);

/** Was die Rueckfrage vor dem Loeschen zeigt. */
export async function erasePreview(tx: Tx, a: Access, memberId: string) {
  const member = await target(tx, a, memberId);
  const [{ worked, coming }, lastRecord, names, otherOrgs] = await Promise.all([
    sortBookings(tx, member),
    tx.timeRecord.findFirst({ where: { organizationId: a.orgId, userId: member.userId }, orderBy: { date: "desc" }, select: { date: true } }),
    knownNames(tx, member),
    tx.organizationMember.count({ where: { userId: member.userId, organizationId: { not: a.orgId } } }),
  ]);
  const lastWorked = [...worked.map((b) => shiftRange(b.shift).date), ...(lastRecord ? [lastRecord.date.toISOString().slice(0, 10)] : [])].sort().at(-1) ?? null;
  // § 16 Abs. 2 ArbZG und § 17 MiLoG: mindestens zwei Jahre.
  const until = lastWorked && yearsLater(lastWorked, 2);
  return { lastWorked, keepUntil: until && until >= berlinDate() ? until : null, comingShifts: coming.length, sameName: names.shared.length > 0, otherOrgs: otherOrgs > 0 };
}

const IN_ORG = '"organizationId" = $3', IN_PLAN = '"scheduleId" IN (SELECT id FROM "schedules" WHERE "organizationId" = $3)';
/** Alle Freitexte, in denen ein Name stehen kann. */
const TEXTS: [table: string, columns: string[], scope: string][] = [
  ["messages", ["subject", "body", "teaser"], IN_ORG],
  ["audit_entries", ["actor", "subject", "action"], IN_ORG],
  ["employee_notes", ["text"], IN_ORG],
  ["branch_issues", ["title", "description"], IN_ORG],
  ["branches", ["notes", "meetingPoint"], IN_ORG],
  ["divisions", ["title", "description"], IN_ORG],
  ["calendar_periods", ["name"], IN_ORG],
  ["time_records", ["comment"], IN_ORG],
  ["time_corrections", ["reason"], IN_ORG],
  ["balance_entries", ["reason"], IN_ORG],
  ["availabilities", ["note"], IN_ORG],
  ["shifts", ["title", "description"], IN_PLAN],
  ["briefings", ["text"], IN_PLAN],
  ["mod_requests", ["note"], `"shiftId" IN (SELECT id FROM "shifts" WHERE ${IN_PLAN})`],
  ["absences", ["note"], '"categoryId" IN (SELECT id FROM "absence_categories" WHERE "organizationId" = $3)'],
];

/** Ersetzt ganze Fundstellen, auch im Genitiv ("Eva Beispiels Schicht"), aber nicht mitten im Wort. */
async function replaceInTexts(tx: Tx, orgId: string, words: string[], replacement: string) {
  if (!words.length) return;
  const letter = "[[:alnum:]äöüßÄÖÜ]", pattern = `(?<!${letter})(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})s?(?!${letter})`;
  for (const [table, columns, scope] of TEXTS)
    for (const column of columns)
      await tx.$executeRawUnsafe(`UPDATE "${table}" SET "${column}" = regexp_replace("${column}", $1, $2, 'gi') WHERE "${column}" ~* $1 AND ${scope}`, pattern, replacement, orgId);
}

/** Nachrichten zu einzelnen Abwesenheiten, Stunden und Zeitkorrekturen nennen Art und Grund. */
const ENTRY_LINK = /#(?:abwesenheit|stunden|korrektur)-(.+)$/;

/** Meldungen ueber eigene Eintraege der Person verschwinden ueberall, auch wenn der Eintrag selbst schon geloescht ist. */
async function deleteEntryMessages(tx: Tx, orgId: string, userId: string, ownEntries: Set<string>) {
  const found = (await tx.message.findMany({ where: { organizationId: orgId, teaser: { not: null }, link: { contains: "#" } }, select: { id: true, senderId: true, link: true } }))
    .flatMap((m) => { const entry = ENTRY_LINK.exec(m.link!)?.[1]; return entry ? [{ ...m, entry }] : []; });
  const where = { id: { in: found.filter((m) => m.senderId === userId && !ownEntries.has(m.entry)).map((m) => m.entry) } }, select = { id: true };
  // Entscheidungen, die eine Leitung ueber Eintraege anderer verschickt hat, bleiben.
  const others = new Set((await Promise.all([tx.absence.findMany({ where, select }), tx.balanceEntry.findMany({ where, select }), tx.timeCorrection.findMany({ where, select })])).flat().map((x) => x.id));
  await tx.message.deleteMany({ where: { id: { in: found.filter((m) => ownEntries.has(m.entry) || (m.senderId === userId && !others.has(m.entry))).map((m) => m.id) } } });
}

/** Loescht das Konto. Nur innerhalb von serial() aufrufen. */
export async function eraseAccount(tx: Tx, a: Access, memberId: string) {
  const member = await target(tx, a, memberId), orgId = a.orgId, userId = member.userId, now = new Date();
  const inPlan = { shift: { schedule: { organizationId: orgId } } }, own = { organizationId: orgId, userId };
  const [{ kept, dropped }, names] = await Promise.all([sortBookings(tx, member), knownNames(tx, member)]);
  // Die Qualifikationen bleiben, damit die Mindestbesetzung vergangener Wochen stimmt.
  const ghost = (await tx.user.create({ data: { ...GHOST, email: `geloescht-${randomUUID()}@example.invalid`, notifyPush: false, notifyEmail: false, memberships: { create: { organizationId: orgId, isActive: false, deletedAt: now, qualifications: member.qualifications, targetHoursPerWeek: 0, workDays: [] } } }, select: { id: true } })).id;

  // Eine vergessene Stempeluhr endet wie beim Ausstempeln, spaetestens mit dem Deaktivieren.
  for (const running of await tx.timeRecord.findMany({ where: { ...own, type: "WATCH", timeTo: null } })) {
    if (!running.startedAt || !running.timeFrom) continue;
    const { endedAt, breakSeconds } = await clockEnd(tx, running, member.deactivatedAt ?? now), timeTo = berlinTime(endedAt);
    await tx.timeRecord.update({ where: { id: running.id }, data: { endedAt, breakSeconds, timeTo, pauseStartedAt: null, branchId: await branchForTime(tx, orgId, userId, { date: running.date.toISOString().slice(0, 10), timeFrom: running.timeFrom, timeTo }) } });
  }

  const [absences, entries, corrections] = await Promise.all([
    tx.absence.findMany({ where: { userId, category: { organizationId: orgId } }, select: { id: true } }),
    tx.balanceEntry.findMany({ where: own, select: { id: true } }),
    tx.timeCorrection.findMany({ where: { organizationId: orgId, record: { userId } }, select: { id: true } }),
  ]);
  await deleteEntryMessages(tx, orgId, userId, new Set([...absences, ...entries, ...corrections].map((x) => x.id)));

  // Was nur die Person betrifft
  await tx.timeCorrection.deleteMany({ where: { id: { in: corrections.map((x) => x.id) } } });
  await tx.absence.deleteMany({ where: { id: { in: absences.map((x) => x.id) } } });
  await tx.balanceEntry.deleteMany({ where: own });
  await tx.employeeNote.deleteMany({ where: { organizationId: orgId, subjectId: userId } });
  await tx.modRequest.deleteMany({ where: { userId, ...inPlan } });
  await tx.shiftOffer.deleteMany({ where: { userId, ...inPlan } });
  await tx.divisionMember.deleteMany({ where: { userId, division: { organizationId: orgId } } });
  await tx.booking.deleteMany({ where: { id: { in: dropped.map((b) => b.id) } } });

  // Was zum Betrieb gehoert, haengt danach am Platzhalter
  await tx.booking.updateMany({ where: { id: { in: kept.map((b) => b.id) } }, data: { userId: ghost } });
  await tx.booking.updateMany({ where: { bookedBy: userId, ...inPlan }, data: { bookedBy: ghost } });
  await tx.timeRecord.updateMany({ where: own, data: { userId: ghost, comment: null } });
  await tx.timeCorrection.updateMany({ where: { organizationId: orgId, requesterId: userId }, data: { requesterId: ghost } });
  await tx.timeCorrection.updateMany({ where: { organizationId: orgId, reviewedBy: userId }, data: { reviewedBy: ghost } });
  await tx.balanceEntry.updateMany({ where: { organizationId: orgId, createdBy: userId }, data: { createdBy: ghost } });
  await tx.balanceEntry.updateMany({ where: { organizationId: orgId, reviewedBy: userId }, data: { reviewedBy: ghost } });
  await tx.employeeNote.updateMany({ where: { organizationId: orgId, authorId: userId }, data: { authorId: ghost } });
  await tx.branchIssue.updateMany({ where: { organizationId: orgId, createdById: userId }, data: { createdById: ghost } });
  // Offenes braucht wieder jemanden: Ein Tauschangebot sucht weiter, Antworten auf Anfragen gehen an die loeschende Person.
  await tx.modRequest.updateMany({ where: { targetUserId: userId, state: "OPEN", ...inPlan }, data: { targetUserId: null, agreed: false } });
  await tx.modRequest.updateMany({ where: { targetUserId: userId, ...inPlan }, data: { targetUserId: ghost } });
  await tx.shiftOffer.updateMany({ where: { askedBy: userId, state: "OPEN", ...inPlan }, data: { askedBy: a.userId } });
  await tx.shiftOffer.updateMany({ where: { askedBy: userId, ...inPlan }, data: { askedBy: ghost } });

  // Nachrichten wie beim endgueltigen Loeschen (messages.ts): Andere behalten ihre Kopie, ohne Kopien verschwindet der Inhalt.
  await tx.messageRecipient.updateMany({ where: { userId, message: { organizationId: orgId } }, data: { userId: ghost, isDeleted: true, removedAt: now } });
  await tx.message.updateMany({ where: { organizationId: orgId, senderId: userId }, data: { senderId: ghost, senderDeleted: true } });
  await tx.message.deleteMany({ where: { organizationId: orgId, senderDeleted: true, recipients: { none: { removedAt: null } } } });

  // Protokoll und Freitexte
  await tx.auditEntry.updateMany({ where: { organizationId: orgId, actorId: userId }, data: { actorId: ghost, actor: GHOST_NAME } });
  await tx.auditEntry.updateMany({ where: { organizationId: orgId, subjectId: userId }, data: { subjectId: ghost, subject: GHOST_NAME } });
  await replaceInTexts(tx, orgId, names.own, GHOST_NAME);
  await replaceInTexts(tx, orgId, [member.user.email, ...(member.user.mobile ? [member.user.mobile] : [])], "[entfernt]");

  // Rechte, Vertrag, Urlaubskonto und Verfuegbarkeiten haengen an der Mitgliedschaft, Kontaktdaten und Zugaenge am Konto.
  await tx.organizationMember.delete({ where: { id: member.id } });
  if (!await tx.organizationMember.count({ where: { userId } })) {
    await tx.session.deleteMany({ where: { userId } });
    await tx.verificationToken.deleteMany({ where: { identifier: member.user.email } });
    await tx.user.delete({ where: { id: userId } });
  }
  await audit(tx, a, "Konto endgültig gelöscht", { ...GHOST, id: ghost });
  return { userId };
}
