/**
 * Anmeldung der Handy-App: ein zufaelliger Schluessel je Geraet. In der
 * Datenbank liegt nur sein Hash; einzelne Geraete lassen sich abmelden.
 */
import { createHash, randomBytes } from "node:crypto";
import { db } from "@/lib/db";

/** So lange ohne Nutzung bleibt ein Geraet angemeldet. */
const IDLE_MS = 60 * 24 * 60 * 60_000;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
export const activeSince = () => new Date(Date.now() - IDLE_MS);

export function bearerToken(header: string | null): string | null {
  return header?.startsWith("Bearer ") ? header.slice(7).trim() : null;
}

export async function createAppSession(user: { id: string; sessionVersion: number }, label: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.$transaction([
    db.appSession.deleteMany({ where: { userId: user.id, OR: [{ lastUsedAt: { lt: activeSince() } }, { sessionVersion: { not: user.sessionVersion } }] } }),
    db.appSession.create({ data: { userId: user.id, tokenHash: hash(token), label, sessionVersion: user.sessionVersion } }),
  ]);
  return token;
}

/** Person zum Schluessel; null, wenn er unbekannt, abgelaufen oder abgemeldet ist. */
export async function appUser(token: string): Promise<{ id: string; sessionVersion: number; appSessionId: string } | null> {
  if (!token) return null;
  const session = await db.appSession.findUnique({ where: { tokenHash: hash(token) } });
  if (!session || session.lastUsedAt < activeSince()) return null;
  // Hoechstens stuendlich schreiben.
  if (Date.now() - session.lastUsedAt.getTime() > 60 * 60_000) await db.appSession.updateMany({ where: { id: session.id }, data: { lastUsedAt: new Date() } });
  return { id: session.userId, sessionVersion: session.sessionVersion, appSessionId: session.id };
}

export async function endAppSession(token: string) {
  await db.appSession.deleteMany({ where: { tokenHash: hash(token) } });
}
