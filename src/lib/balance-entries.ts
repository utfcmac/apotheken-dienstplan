/**
 * Ueberstunden und Minusstunden fuer Betriebe ohne Zeiterfassung.
 *
 * Es gibt sie nur, wenn der veroeffentlichte Dienstplan als geleistet gilt.
 * Zaehlen dagegen erfasste Zeiten, stecken Ueberstunden schon darin und
 * wuerden doppelt zaehlen.
 */
import type { BalanceEntry, Prisma } from "@prisma/client";
import { db } from "./db";
import { ApiError } from "./errors";
import { accounts, balanceStartOf, contractInclude } from "./balance";
import { berlinDate } from "./berlin";
import type { Access } from "./access";

export async function planCounts(orgId: string, tx: Prisma.TransactionClient = db): Promise<boolean> {
  return (await tx.timeSettings.findUnique({ where: { organizationId: orgId }, select: { balanceSource: true } }))?.balanceSource === "PLANNED";
}
export async function requirePlanCounts(orgId: string, tx: Prisma.TransactionClient) {
  if (!await planCounts(orgId, tx)) throw new ApiError("Für das Stundenkonto zählen die erfassten Zeiten. Bitte Überstunden dort eintragen.", 409);
}

/** 90 wird zu "+1:30 Std.". */
export function signedDuration(minutes: number): string {
  const m = Math.abs(minutes);
  return `${minutes < 0 ? "−" : "+"}${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")} Std.`;
}
export function entryView(e: BalanceEntry) {
  return { id: e.id, date: e.date.toISOString().slice(0, 10), minutes: e.minutes, reason: e.reason, status: e.status };
}

/** Eigenes Stundenkonto fuer die App. */
export async function ownHours(a: Access) {
  if (!await planCounts(a.orgId)) return null;
  const today = berlinDate();
  const [member, entries] = await Promise.all([
    db.organizationMember.findUniqueOrThrow({ where: { id: a.memberId }, include: contractInclude }),
    db.balanceEntry.findMany({ where: { organizationId: a.orgId, userId: a.userId }, orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 30 }),
  ]);
  const account = (await accounts(a.orgId, [member], today.slice(0, 8) + "01", today)).get(a.userId);
  return { start: balanceStartOf(member), balanceMinutes: account?.balance ?? null, until: account?.until ?? null, entries: entries.map(entryView) };
}
