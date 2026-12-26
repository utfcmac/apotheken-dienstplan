import type { IncomingHttpHeaders } from "node:http";

const hostOf = (url: string | undefined) => { try { return new URL(url!).host.toLowerCase(); } catch { return null; } };

/**
 * Kommt die Anfrage von einer Seite dieses Servers? Der Browser schickt die
 * Anmeldung auch bei Seiten unter derselben Domain oder mit anderem Port mit;
 * aendern duerfen solche Seiten hier nichts. Handy-App und Programme nennen
 * keine Herkunft, dort gibt es auch keine fremde Seite.
 */
export function isOwnOrigin(headers: IncomingHttpHeaders, ownUrls: (string | undefined)[] = [process.env.APP_URL, process.env.AUTH_URL]): boolean {
  const site = headers["sec-fetch-site"];
  if (site) return site === "same-origin" || site === "none";
  if (headers.origin === undefined) return true;
  const origin = hostOf(headers.origin);
  // Kopfzeilen wie X-Forwarded-Host kann eine fremde Seite nicht setzen.
  const own = [headers.host, headers["x-forwarded-host"], ...ownUrls.map(hostOf)].flat().map((h) => h?.toLowerCase());
  return !!origin && own.includes(origin);
}
