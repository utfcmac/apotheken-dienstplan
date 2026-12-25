/* eslint-disable @typescript-eslint/no-explicit-any */
/** Zugang der Handy-App: Anmeldung, Schluessel, Abmelden und Grenzen. */
import { readdir } from "node:fs/promises";
import type { TestContext } from "./permissions";

export async function appTests(t: TestContext) {
  const { check, users, base, password } = t;
  const call = async (path: string, method: string, token?: string, data?: unknown) => {
    const res = await fetch(base + path, { method, redirect: "manual", headers: { "Content-Type": "application/json", ...(token !== undefined ? { Authorization: "Bearer " + token } : {}) }, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
    return { status: res.status, data: await res.json().catch(() => null) as any };
  };
  const login = (email: string, pass = password, device = "Testhandy") => call("/api/app/login", "POST", undefined, { email, password: pass, device });

  check((await login(users.apoC.email, "falsch")).status === 401 && (await login("niemand@dienstplan-test.invalid")).status === 401, "app login rejects wrong credentials alike");
  const one = await login(users.apoC.email.toUpperCase()), two = await login(users.apoC.email, password, "Zweithandy");
  check(one.status === 200 && one.data.token.length >= 43 && one.data.token !== two.data.token, "app login returns one key per phone");
  const start = await call("/api/app/start", "GET", one.data.token);
  check(start.status === 200 && start.data.firstName === users.apoC.firstName && start.data.shifts.length > 0 && start.data.shifts.every((s: any) => /^\d{4}-\d\d-\d\d$/.test(s.date) && !("bookings" in s)), "app sees own shifts and no co-workers");
  const shift = start.data.shifts.find((s: any) => !s.confirmed);
  if (shift) await call("/api/bookings", "PATCH", one.data.token, { shiftId: shift.id });
  check((await call("/api/app/start", "GET", one.data.token)).data.shifts.every((s: any) => s.confirmed || s.id !== shift?.id), "shift can be confirmed from the app");

  // Der Schluessel gilt nur fuer Schnittstellen und nur mit den eigenen Rechten
  check((await call("/dashboard", "GET", one.data.token)).status === 307, "key opens no pages");
  check((await call("/api/settings", "GET", one.data.token)).status === 403, "app has the same permissions as the browser");
  check((await call("/api/app/start", "GET")).status === 307 && (await call("/api/app/start", "GET", "")).status !== 200, "no access without a key");
  const admin = new t.Session();
  await admin.login(users.foreign.email);
  const mixed = await fetch(base + "/api/me", { redirect: "manual", headers: { Cookie: admin.cookie(), Authorization: "Bearer falsch" } });
  check(mixed.status === 401, "an invalid key is never replaced by a browser session");

  // Jede Schnittstelle prueft selbst: mit falschem Schluessel darf keine antworten.
  const open = ["/api/auth", "/api/health", "/api/calendar", "/api/app/login", "/api/app/session"], leaks: string[] = [];
  for (const file of (await readdir("src/app/api", { recursive: true })).map((f) => f.replace(/\\/g, "/")).filter((f) => f.endsWith("route.ts"))) {
    const path = "/api/" + file.replace(/\/?route\.ts$/, "").replace(/\[[^\]]+\]/g, "x");
    if (open.some((o) => path.startsWith(o))) continue;
    for (const method of ["GET", "POST", "PATCH", "PUT", "DELETE"]) {
      const { status } = await call(path, method, "falsch", method === "GET" ? undefined : {});
      if (![401, 405].includes(status)) leaks.push(method + " " + path + " " + status);
    }
  }
  check(!leaks.length, "every endpoint rejects an unknown key " + leaks.join(", "));

  // Geraete einzeln abmelden
  const c = new t.Session(), a = new t.Session();
  await c.login(users.apoC.email);
  await a.login(users.apoA.email);
  const { phones } = await c.request("/api/me/phones");
  check(phones.length === 2 && !JSON.stringify(phones).includes("tokenHash"), "own phones are listed without secrets");
  const lost = phones.find((p: any) => p.label === "Zweithandy");
  await a.request("/api/me/phones", "DELETE", { id: lost.id });
  check((await call("/api/app/start", "GET", two.data.token)).status === 200, "nobody signs out phones of others");
  await c.request("/api/me/phones", "DELETE", { id: lost.id });
  check((await call("/api/app/start", "GET", two.data.token)).status === 401 && (await call("/api/app/start", "GET", one.data.token)).status === 200, "a lost phone can be signed out on its own");
  await call("/api/app/session", "DELETE", one.data.token);
  check((await call("/api/app/start", "GET", one.data.token)).status === 401, "signing out in the app ends the key");

  // Neues Passwort und Deaktivieren beenden die App
  const three = await login(users.apoC.email);
  await c.request("/api/me/password", "POST", { current: password, next: "NeuesPasswort2027" });
  check((await call("/api/app/start", "GET", three.data.token)).status === 401, "a new password signs out all phones");
  const four = await login(users.apoB.email);
  await admin.request("/api/employees/" + users.apoB.memberId, "DELETE");
  check((await call("/api/app/start", "GET", four.data.token)).status === 401 && (await login(users.apoB.email)).status === 401, "deactivated people lose access in the app");
  for (let i = 0; i < 5; i++) await login(users.pkaD.email, "falsch");
  check((await login(users.pkaD.email)).status === 429, "app login is locked after too many attempts");
}
