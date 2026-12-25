import { db } from "./db";
import { addDate, berlinTime, minuteOfDay, shiftRange } from "./berlin";
import type { Access } from "./access";
import { ineffectiveBookings, shiftInclude, shiftView } from "./planning";

/** Eigene, veroeffentlichte Schichten ab jetzt (60 Tage), mit offenem Tauschangebot. */
export async function ownShifts(a: Access, today: string) {
  const year = Number(today.slice(0, 4));
  const shifts = await db.shift.findMany({
    where: { deletedAt: null, bookings: { some: { userId: a.userId } }, schedule: { organizationId: a.orgId, deletedAt: null, isPublic: true, year: { gte: year - 1, lte: year + 1 } } },
    include: shiftInclude,
  });
  const now = Date.parse(today) / 60000 + minuteOfDay(berlinTime());
  const upcoming = shifts.map((s) => ({ s, r: shiftRange(s) })).filter(({ r }) => r.end > now && r.date <= addDate(today, 60)).sort((x, y) => x.r.start - y.r.start);
  const [gone, swaps] = await Promise.all([
    ineffectiveBookings(db, a.orgId, upcoming.map(({ s }) => s)),
    db.modRequest.findMany({ where: { userId: a.userId, kind: "SWAP", state: "OPEN", shiftId: { in: upcoming.map(({ s }) => s.id) } }, select: { id: true, shiftId: true, targetUserId: true } }),
  ]);
  return upcoming.map(({ s, r }) => {
    const swap = swaps.find((x) => x.shiftId === s.id);
    return {
      ...shiftView(s, a, gone),
      /** Eigenes Tauschangebot; taken: jemand moechte uebernehmen, die Planung entscheidet noch. */
      swap: swap ? { id: swap.id, taken: !!swap.targetUserId } : null,
      canSwap: !swap && r.start > now,
    };
  });
}
