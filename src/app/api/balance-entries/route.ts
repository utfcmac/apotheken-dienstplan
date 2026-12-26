import { z } from "zod";
import { api, body, serial, ApiError } from "@/lib/api";
import { canStaff, requireAccess, staffHolders, staffIds } from "@/lib/access";
import { balanceStartOf } from "@/lib/balance";
import { entryView, planCounts, requirePlanCounts, signedDuration } from "@/lib/balance-entries";
import { berlinDate, validDate } from "@/lib/berlin";
import { db } from "@/lib/db";
import { emitChange } from "@/lib/emit";
import { notify } from "@/lib/planning";
import { staffMember } from "@/lib/staff";
import { sprungziel } from "@/lib/sprungziele";
import { requirePace } from "@/lib/login-throttle";

/**
 * Ohne Angabe: offene Meldungen, die man entscheiden darf. Mit memberId: alle
 * Buchungen dieser Person (die eigenen immer, fremde mit "Stammdaten bearbeiten").
 */
export async function GET(request: Request) {
  return api(async () => {
    const a = await requireAccess(), memberId = new URL(request.url).searchParams.get("memberId");
    const enabled = await planCounts(a.orgId);
    if (memberId) {
      const target = await staffMember(a, memberId, "EDIT_PROFILE", true), decides = canDecide(a, target.userId);
      const entries = enabled ? await db.balanceEntry.findMany({ where: { organizationId: a.orgId, userId: target.userId }, orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 100 }) : [];
      return { enabled, start: balanceStartOf(target), direct: decides, entries: entries.map((e) => ({ ...entryView(e), canDecide: decides && e.status === "PENDING", canWithdraw: e.userId === a.userId && e.status === "PENDING" })) };
    }
    const people = staffIds(a, "EDIT_PROFILE")?.filter((id) => id !== a.userId) ?? null;
    if (!enabled || (people && !people.length)) return { enabled: false, entries: [] };
    const entries = await db.balanceEntry.findMany({
      where: { organizationId: a.orgId, status: "PENDING", ...(people ? { userId: { in: people } } : {}) },
      include: { user: { select: { firstName: true, lastName: true } } }, orderBy: { date: "asc" }, take: 100,
    });
    return { enabled, entries: entries.map((e) => ({ ...entryView(e), user: e.user })) };
  });
}

/** Wie bei Zeitkorrekturen: Admins entscheiden auch eigene, Manager nie. */
function canDecide(a: Parameters<typeof canStaff>[0], userId: string) {
  return a.isAdmin || (userId !== a.userId && canStaff(a, "EDIT_PROFILE", userId));
}

const input = z.object({
  /** Ohne Angabe die eigene Person. */
  memberId: z.string().optional(),
  date: z.string().refine(validDate, "Ungültiges Datum."),
  /** Positiv fuer Ueberstunden, negativ fuer Minusstunden. */
  minutes: z.number().int().min(-60000).max(60000).refine((m) => m !== 0, "Bitte eine Dauer angeben."),
  reason: z.string().trim().min(3, "Bitte einen Grund angeben.").max(500),
});

/** Melden (wartet auf Genehmigung) oder, mit dem Recht dazu, direkt buchen. */
export async function POST(request: Request) {
  return api(async () => {
    const a = await requireAccess(), data = await body(request, input);
    const target = await staffMember(a, data.memberId ?? a.memberId, "EDIT_PROFILE", true), direct = canDecide(a, target.userId);
    if (!target.isActive) throw new ApiError("Nicht gefunden.", 404);
    if (!direct && Math.abs(data.minutes) > 1440) throw new ApiError("Pro Tag sind höchstens 24 Stunden möglich.");
    if (data.date > berlinDate()) throw new ApiError("Der Tag liegt in der Zukunft.");
    const start = balanceStartOf(target);
    if (data.date < start) throw new ApiError(`Das Stundenkonto beginnt erst am ${german(start)}.`);
    if (!direct) requirePace("antrag", a.userId);
    const entry = await serial(async (tx) => {
      await requirePlanCounts(a.orgId, tx);
      const same = { organizationId: a.orgId, userId: target.userId, date: new Date(data.date), minutes: data.minutes, reason: data.reason };
      if (await tx.balanceEntry.findFirst({ where: { ...same, status: { not: "DECLINED" } } })) throw new ApiError("Genau das ist schon eingetragen.", 409);
      const created = await tx.balanceEntry.create({ data: { ...same, createdBy: a.userId, ...(direct ? { status: "APPROVED" as const, reviewedBy: a.userId, reviewedAt: new Date() } : {}) } });
      const what = `${signedDuration(data.minutes)} am ${german(data.date)}`;
      if (direct) await notify(tx, a.orgId, a.userId, [target.userId], "Stundenkonto geändert", `${what}: ${data.reason}`, undefined, { teaser: what, link: sprungziel.eigeneStunden(created.id) });
      else await notify(tx, a.orgId, a.userId, await staffHolders(tx, a.orgId, target.userId, "EDIT_PROFILE"), data.minutes > 0 ? "Überstunden zur Freigabe" : "Minusstunden zur Freigabe", `${what}: ${data.reason}`, undefined, { teaser: what, link: sprungziel.stundenFreigabe(created.id) });
      return created;
    });
    emitChange(a.orgId, [target.userId]);
    return { entry: entryView(entry) };
  });
}

const german = (date: string) => date.split("-").reverse().join(".");
