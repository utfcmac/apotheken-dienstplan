import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { can, canSee, type Access } from "./access";

type Recipient = { userId: string; isRead: boolean; user?: { id: string; firstName: string; lastName: string; profileImage?: string | null } };

/** Die eigene Kopie, solange sie nicht endgueltig geloescht ist. */
export const ownCopy = (userId: string) => ({ userId, removedAt: null });

/** Nachrichten, die eine Person noch hat: als Absender oder Empfaenger. */
export const involving = (userId: string) => ({ OR: [{ senderId: userId, senderDeleted: false }, { recipients: { some: ownCopy(userId) } }] });

/**
 * Loescht die eigenen Kopien endgueltig. Der Absender sieht weiterhin, wer die
 * Nachricht bekommen und gelesen hat. Hat niemand mehr eine Kopie, verschwindet
 * die Nachricht samt Inhalt.
 */
export async function removeCopies(tx: Prisma.TransactionClient, userId: string, messageIds: string[]) {
  await tx.messageRecipient.updateMany({ where: { messageId: { in: messageIds }, ...ownCopy(userId) }, data: { isDeleted: true, removedAt: new Date() } });
  await tx.message.deleteMany({ where: { id: { in: messageIds }, senderDeleted: true, recipients: { none: { removedAt: null } } } });
}

/**
 * Empfaengerliste fuer die Ausgabe: nur Personen, die die betrachtende Person
 * auch sonst sehen darf; der Rest erscheint nur als Anzahl.
 */
export function recipientsFor<T extends Recipient>(recipients: T[], people: Set<string> | null, viewerId: string) {
  const visible = recipients.filter((r) => r.userId === viewerId || canSee(people, r.userId));
  return { recipients: visible, hiddenRecipients: recipients.length - visible.length };
}

/** Darf die Person eine Nachricht zu dieser Schicht schreiben? Nur zu Schichten, die sie sehen darf. */
export async function shiftVisibleForMessage(a: Access, shiftId: string): Promise<boolean> {
  const shift = await db.shift.findFirst({
    where: { id: shiftId, deletedAt: null, schedule: { organizationId: a.orgId, deletedAt: null } },
    select: { schedule: { select: { branchId: true, isPublic: true } }, bookings: { where: { userId: a.userId }, select: { id: true } } },
  });
  if (!shift) return false;
  const branchId = shift.schedule.branchId;
  const planner = can(a, "VIEW_SCHEDULE", branchId) && (a.isAdmin || a.role === "MANAGER");
  return planner || (shift.schedule.isPublic && (shift.bookings.length > 0 || can(a, "REQUEST_SHIFTS", branchId)));
}
