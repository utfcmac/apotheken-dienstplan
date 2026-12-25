import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "./db";

/**
 * Alle Zugaenge einer Person beenden: Browser, App, Kalender-Link und
 * Benachrichtigungen. Fuer neue Passwoerter und beim Deaktivieren.
 */
export async function endAllAccess(tx: Prisma.TransactionClient, userId: string, data: Prisma.UserUpdateInput = {}) {
  await tx.user.update({ where: { id: userId }, data: { ...data, sessionVersion: { increment: 1 }, calendarHash: null } });
  await tx.appSession.deleteMany({ where: { userId } });
  await tx.pushDevice.deleteMany({ where: { userId } });
}

/** Eine Browser-Anmeldung beim Abmelden ungueltig machen. */
export async function revokeLogin(id: string, expiresAt: Date) {
  await db.revokedLogin.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await db.revokedLogin.createMany({ data: { id, expiresAt }, skipDuplicates: true });
}

/** Anmeldungen ohne Kennung stammen aus der Zeit davor und gelten nicht mehr. */
export async function isLoginValid(id: string | undefined): Promise<boolean> {
  return !!id && !await db.revokedLogin.findUnique({ where: { id }, select: { id: true } });
}

/** In der Datenbank liegt vom Einladungslink nur der Pruefwert. */
export const linkHash = (token: string) => createHash("sha256").update(token).digest("hex");
