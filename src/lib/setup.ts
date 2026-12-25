/**
 * Ersteinrichtung und Startpruefung des Servers.
 */
import { randomInt, timingSafeEqual } from "node:crypto";
import { db } from "./db";

const store = globalThis as { __setupCode?: string };
// Ohne leicht verwechselbare Zeichen.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/**
 * Solange kein Betrieb angelegt ist, koennte jeder, der die Adresse kennt,
 * Inhaber werden. Deshalb verlangt die Einrichtung einen Code, der nur im
 * Protokoll des Servers steht. Er gilt bis zum naechsten Neustart.
 */
export async function announceSetupCode() {
  if (await db.organization.count()) return;
  const part = () => Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  store.__setupCode = `${part()}-${part()}`;
  console.log(`> Noch kein Betrieb angelegt. Einrichtungscode fuer /register: ${store.__setupCode}`);
}

export function isSetupCode(input: string): boolean {
  const code = Buffer.from(store.__setupCode ?? ""), given = Buffer.from(input.trim().toUpperCase());
  return code.length > 0 && code.length === given.length && timingSafeEqual(code, given);
}

/** Grund, warum der Server mit diesen Werten nicht starten darf. */
export function configProblem(env: NodeJS.ProcessEnv): string | null {
  const secret = env.AUTH_SECRET ?? env.NEXTAUTH_SECRET ?? "";
  if (secret.includes("CHANGE_ME") || secret.length < 32) return "AUTH_SECRET in der .env fehlt, ist zu kurz oder noch der Beispielwert. Damit koennte sich jeder ohne Passwort anmelden. Neuer Wert: openssl rand -hex 32";
  return null;
}
