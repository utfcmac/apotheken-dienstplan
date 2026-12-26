import { api } from "@/lib/api";
import { requireAccess } from "@/lib/access";
import { ownPhone } from "@/lib/auth-helpers";
import { ownHours } from "@/lib/balance-entries";
import { berlinDate } from "@/lib/berlin";
import { db } from "@/lib/db";
import { noticeFor } from "@/lib/delivery";
import { firebaseClient } from "@/lib/firebase";
import { ownCopy } from "@/lib/messages";
import { ownShifts } from "@/lib/own-shifts";
import { ownOffers } from "@/lib/replacement";

/** Laufende Stempeluhr. Sekunden statt Uhrzeiten: die Uhr des Handys kann falsch gehen. */
async function clock(organizationId: string, userId: string) {
  const running = await db.timeRecord.findFirst({ where: { organizationId, userId, type: "WATCH", timeTo: null } });
  if (!running) return null;
  const now = Date.now(), started = (running.startedAt ?? running.createdAt).getTime();
  const pause = running.pauseStartedAt ? Math.max(0, Math.round((now - running.pauseStartedAt.getTime()) / 1000)) : 0;
  return { date: running.date.toISOString().slice(0, 10), from: running.timeFrom, paused: !!running.pauseStartedAt, workedSeconds: Math.max(0, Math.round((now - started) / 1000) - running.breakSeconds - pause), breakSeconds: running.breakSeconds + pause };
}

/** Ungelesene Nachrichten der letzten Woche, neueste zuerst; mit demselben kurzen Text wie Push und E-Mail. */
async function news(organizationId: string, userId: string) {
  const rows = await db.message.findMany({
    where: { organizationId, createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60_000) }, recipients: { some: { ...ownCopy(userId), isRead: false, isDeleted: false } } },
    orderBy: { createdAt: "desc" }, take: 20,
    select: { id: true, subject: true, teaser: true, link: true, createdAt: true },
  });
  return rows.map((m) => ({ id: m.id, at: m.createdAt.toISOString(), ...noticeFor(m) }));
}

/**
 * Startdaten der Handy-App. Die Felder sind ein Vertrag mit bereits
 * installierten Apps: ergaenzen ist erlaubt, entfernen oder umdeuten nicht.
 */
export async function GET() {
  return api(async () => {
    const a = await requireAccess(), today = berlinDate(), phoneId = await ownPhone();
    const [shifts, offers, running, hours, unread, phone] = await Promise.all([ownShifts(a, today), ownOffers(a), clock(a.orgId, a.userId), ownHours(a), news(a.orgId, a.userId), phoneId ? db.appSession.findUnique({ where: { id: phoneId }, select: { pushToken: true } }) : null]);
    return {
      userId: a.userId, firstName: a.member.user.firstName, lastName: a.member.user.lastName, organization: a.member.organization.name, today,
      shifts: shifts.map((s) => ({
        id: s.id, date: s.date, from: s.shiftFrom, to: s.shiftTo, endsNextDay: s.endsNextDay, nightDuty: s.kind === "NIGHT_DUTY",
        title: s.title, notes: s.description,
        branch: s.branch && { name: s.branch.name, address: s.branch.address, meetingPoint: s.branch.meetingPoint },
        confirmed: s.bookings.some((b) => b.userId === a.userId && !!b.confirmedAt),
        /** Eigenes Tauschangebot; null, wenn keines offen ist. */
        swap: s.swap,
        /** An dem Tag abwesend gemeldet, die Planung sucht Ersatz. */
        unavailable: s.bookings.some((b) => b.userId === a.userId && !!b.unavailable),
      })),
      offers: offers.map((o) => ({ id: o.id, date: o.date, from: o.shiftFrom, to: o.shiftTo, endsNextDay: o.endsNextDay, nightDuty: o.kind === "NIGHT_DUTY", title: o.title, branch: o.branch, hint: o.hint })),
      clock: running,
      /** Stundenkonto mit Ueber- und Minusstunden; null, wenn erfasste Zeiten zaehlen. */
      hours,
      /** Damit meldet die App Neues auch ohne Push. */
      news: unread,
      /** Angaben fuer Firebase; null, wenn der Server keinen Push an die App kann. */
      push: firebaseClient(),
      /** Kennt der Server eine Adresse dieses Handys? Sonst meldet sich die App neu an. */
      pushReady: !!phone?.pushToken,
    };
  });
}
