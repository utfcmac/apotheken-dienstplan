import { auth } from "@/lib/auth";
import { NextResponse } from "next/server";

export const proxy = auth((req) => {
  const { pathname } = req.nextUrl;

  const publicPaths = ["/login", "/register", "/activate", "/api/auth", "/api/health", "/api/app/login"];
  const isPublic = publicPaths.some((p) => pathname.startsWith(p));

  // Die Handy-App hat keine Browser-Sitzung. Ihren Schluessel prueft jede
  // Schnittstelle selbst (getCurrentMember); Seiten gibt es damit nicht.
  if (pathname.startsWith("/api/") && req.headers.get("authorization")?.startsWith("Bearer ")) return NextResponse.next();

  if (!isPublic && !req.auth) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  return NextResponse.next();
});

export const config = {
  matcher: ["/((?!_next|favicon.ico|.*\\..*).*)"],
};
