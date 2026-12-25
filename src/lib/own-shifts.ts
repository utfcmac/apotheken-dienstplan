import { db } from "./db";
import { addDate, berlinTime, minuteOfDay, shiftRange } from "./berlin";
import type { Access } from "./access";
import { ineffectiveBookings, shiftInclude, shiftView } from "./planning";

/** Eigene, veroeffentlichte Schichten ab jetzt (60 Tage). */
export async function ownShifts(a: Access, today: string) {
  const year = Number(today.slice(0, 4));
  const shifts = await db.shift.findMany({
    where: { deletedAt: null, bookings: { some: { userId: a.userId } }, schedule: { organizationId: a.orgId, deletedAt: null, isPublic: true, year: { gte: year - 1, lte: year + 1 } } },
    include: shiftInclude,
  });
  const now = Date.parse(today) / 60000 + minuteOfDay(berlinTime());
  const own = shifts.map((s) => ({ s, r: shiftRange(s) })).filter(({ r }) => r.end > now && r.date <= addDate(today, 60)).sort((x, y) => x.r.start - y.r.start).map(({ s }) => s);
  const gone = await ineffectiveBookings(db, a.orgId, own);
  return own.map((s) => shiftView(s, a, gone));
}
