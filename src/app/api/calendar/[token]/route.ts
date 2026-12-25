import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { addDate, berlinDate, shiftRange } from "@/lib/berlin";
import { calendar } from "@/lib/ics";
import { ineffectiveBookings, shiftInclude } from "@/lib/planning";

/**
 * Eigene Schichten als Kalender-Abo. Kalenderprogramme koennen sich nicht
 * anmelden, deshalb zaehlt allein der geheime Link. Er zeigt nur eigene,
 * veroeffentlichte Schichten und keine Namen anderer.
 */
export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  const token = /^([A-Za-z0-9_-]{43})\.ics$/.exec((await context.params).token)?.[1];
  const user = token ? await db.user.findUnique({ where: { calendarHash: createHash("sha256").update(token).digest("hex") }, select: { id: true, memberships: { where: { isActive: true, isActivated: true, organization: { deletedAt: null } }, select: { organizationId: true } } } }) : null;
  if (!user?.memberships.length) return new Response("Nicht gefunden", { status: 404 });
  const today = berlinDate(), first = addDate(today, -30), last = addDate(today, 365), year = Number(today.slice(0, 4));
  const events = [];
  for (const { organizationId } of user.memberships) {
    const shifts = await db.shift.findMany({ where: { deletedAt: null, bookings: { some: { userId: user.id } }, schedule: { organizationId, deletedAt: null, isPublic: true, year: { gte: year - 1, lte: year + 1 } } }, include: shiftInclude });
    const ineffective = await ineffectiveBookings(db, organizationId, shifts);
    for (const s of shifts) {
      const range = shiftRange(s), own = s.bookings.find((b) => b.userId === user.id)!;
      if (range.date < first || range.date > last || ineffective.has(own.id)) continue;
      events.push({ id: s.id, start: range.start, end: range.end, title: [s.kind === "NIGHT_DUTY" ? "Notdienst" : "Dienst", s.title].filter(Boolean).join(": "), location: [s.schedule.branch?.name, s.schedule.branch?.address].filter(Boolean).join(", ") || null });
    }
  }
  events.sort((a, b) => a.start - b.start);
  return new Response(calendar("Dienstplan", events), { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="dienstplan.ics"', "Cache-Control": "private, no-store" } });
}
