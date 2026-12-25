import type { IncomingHttpHeaders } from "node:http";
import { isIP } from "node:net";

/** Kopfzeile, mit der server.ts die Adresse des Aufrufers weitergibt. Von aussen mitgeschickte Werte werden ueberschrieben. */
export const CLIENT_ADDRESS = "x-dienstplan-adresse";

/** Eigener Rechner oder eigenes Netz: dort steht der Reverse Proxy. */
function isPrivate(ip: string): boolean {
  return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd])/i.test(ip);
}

/** Bei IPv6 gehoert einem Anschluss ein ganzes /64-Netz. */
function group(ip: string): string {
  if (isIP(ip) !== 6) return ip;
  const [head, tail] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [], right = tail ? tail.split(":") : [];
  const parts = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return parts.slice(0, 4).map((p) => p.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

/**
 * Adresse des Aufrufers. Kommt die Verbindung vom Reverse Proxy, zaehlt der
 * letzte Eintrag in X-Forwarded-For: den hat der Proxy selbst geschrieben,
 * alles davor kann erfunden sein.
 */
export function clientAddress(remote: string | undefined, headers: IncomingHttpHeaders): string {
  const direct = (remote ?? "").replace(/^::ffff:/i, "");
  const forwarded = String(headers["x-forwarded-for"] ?? "").split(",").pop()!.trim().replace(/^::ffff:/i, "");
  return group(isPrivate(direct) && isIP(forwarded) ? forwarded : direct) || "unbekannt";
}

export const addressOf = (request: Request) => request.headers.get(CLIENT_ADDRESS) ?? "unbekannt";
