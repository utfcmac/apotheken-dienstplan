/**
 * Schutz gegen Passwort-Raten und gegen Ueberlastung durch teure Anfragen.
 *
 * Jeder Versuch zaehlt, bevor das Passwort geprueft wird. So hilft es nicht,
 * viele Versuche gleichzeitig zu schicken. Erfolgreiche Versuche werden wieder
 * abgezogen.
 *
 * Bewusst im Arbeitsspeicher: Beim Neustart der App ist alles zurueckgesetzt.
 * Das reicht fuer eine selbst gehostete Installation mit einem App-Container.
 */

import { ApiError } from "./errors";

const WINDOW_MS = 15 * 60_000; // 15 Minuten
/** Obergrenze fuer gemerkte Schluessel, damit erfundene Adressen den Speicher nicht fuellen. */
const MAX_KEYS = 20_000;

/** Schluessel -> Zeitpunkte der Versuche (epoch ms), zuletzt benutzte hinten. */
const attempts = new Map<string, number[]>();

function recent(key: string, now: number, windowMs = WINDOW_MS): number[] {
  return (attempts.get(key) ?? []).filter((t) => t > now - windowMs);
}

export type Limit = { key: string; max: number; windowMs?: number };

/** true, wenn fuer einen der Schluessel aktuell zu viele Versuche vorliegen. */
export function isBlocked(limits: Limit[]): boolean {
  const now = Date.now();
  return limits.some(({ key, max, windowMs }) => recent(key, now, windowMs).length >= max);
}

/** Versuch anmelden. false: eine Grenze ist erreicht, der Versuch darf nicht stattfinden. */
export function startAttempt(limits: Limit[]): boolean {
  if (isBlocked(limits)) return false;
  const now = Date.now();
  for (const { key, windowMs } of limits) {
    const list = recent(key, now, windowMs);
    list.push(now);
    attempts.delete(key);
    attempts.set(key, list);
  }
  for (const key of attempts.keys()) {
    if (attempts.size <= MAX_KEYS) break;
    attempts.delete(key);
  }
  return true;
}

/** Nach einem erfolgreichen Versuch: der erste Schluessel wird geleert, bei den uebrigen zaehlt nur dieser Versuch nicht mit. */
export function attemptSucceeded([own, ...shared]: Limit[]): void {
  attempts.delete(own.key);
  for (const { key } of shared) {
    const list = attempts.get(key);
    list?.pop();
    if (!list?.length) attempts.delete(key);
  }
}

/**
 * Grenzen fuer die Anmeldung. Von einem Anschluss aus sind je Konto fuenf
 * Versuche moeglich. Die Grenze fuer das Konto insgesamt liegt hoeher, damit
 * Fremde es nicht mit wenigen falschen Versuchen sperren koennen.
 */
export const loginLimits = (email: string, address: string): Limit[] => [
  { key: `konto:${email.toLowerCase()}|${address}`, max: 5 },
  { key: `konto:${email.toLowerCase()}`, max: 25 },
  { key: `anschluss:${address}`, max: 40 },
];

/** Eigenes Passwort zur Bestaetigung. */
export const passwordLimits = (userId: string): Limit[] => [{ key: `passwort:${userId}`, max: 5 }];

/** Seiten ohne Anmeldung, die viel Rechenzeit kosten. */
export const publicLimits = (what: string, address: string): Limit[] => [{ key: `${what}:${address}`, max: 20 }];

/**
 * Was eine angemeldete Person in einer Stunde an andere ausloesen kann. Jede
 * Nachricht und jeder Antrag geht auch per E-Mail und Push hinaus; im Alltag
 * erreicht niemand diese Grenzen.
 */
const HOURLY = { nachricht: { max: 60, text: "Nachrichten" }, antrag: { max: 60, text: "Anträge und Meldungen" } };
export function requirePace(kind: keyof typeof HOURLY, userId: string) {
  const { max, text } = HOURLY[kind];
  if (!startAttempt([{ key: `${kind}:${userId}`, max, windowMs: 60 * 60_000 }])) throw new ApiError(`Du hast in der letzten Stunde sehr viele ${text} verschickt. Bitte später erneut versuchen.`, 429);
}
