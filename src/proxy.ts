import { auth } from "@/lib/auth";
import { NextResponse, type NextRequest } from "next/server";
import { anmeldePfad } from "@/lib/sprungziele";

/**
 * Seiten duerfen nur Skripte ausfuehren, die der Server selbst mit dem
 * Einmalwert dieser Anfrage ausgeliefert hat. Eingeschleuster Code bleibt
 * damit wirkungslos und Daten gehen nur an diesen Server.
 */
function page(req: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const policy = [
    "default-src 'self'",
    // Den Entwicklungsmodus von React gibt es nicht ohne eval.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${process.env.NODE_ENV === "production" ? "" : " 'unsafe-eval'"}`,
    // Oberflaeche und Diagramme setzen Farben und Breiten direkt am Element.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  // Fuer die Umleitung zur Anmeldung im Seitenrahmen.
  headers.set("x-pfad", req.nextUrl.pathname + req.nextUrl.search);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const proxy = auth((req) => {
  const { pathname } = req.nextUrl;

  const publicPaths = ["/login", "/register", "/activate", "/api/auth", "/api/health", "/api/app/login", "/api/calendar/"];
  const isPublic = publicPaths.some((p) => pathname.startsWith(p));

  // Die Handy-App hat keine Browser-Sitzung. Ihren Schluessel prueft jede
  // Schnittstelle selbst (getCurrentMember); Seiten gibt es damit nicht.
  if (pathname.startsWith("/api/") && req.headers.get("authorization")?.startsWith("Bearer ")) return NextResponse.next();

  if (!isPublic && !req.auth) {
    return NextResponse.redirect(new URL(pathname.startsWith("/api/") ? "/login" : anmeldePfad(pathname + req.nextUrl.search), req.url));
  }

  return pathname.startsWith("/api/") ? NextResponse.next() : page(req);
});

export const config = {
  // Nur echte Dateien aus public/ ausnehmen: Sonst liefe jede Adresse mit Punkt ohne diesen Schutz.
  matcher: ["/((?!_next/|(?:favicon\\.ico|sw\\.js|apple-touch-icon\\.png|badge-96\\.png|icon-(?:maskable-)?\\d+\\.png|icon\\.svg|manifest\\.webmanifest)$).*)"],
};
