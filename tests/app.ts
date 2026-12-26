/* eslint-disable @typescript-eslint/no-explicit-any */
/** Zugang der Handy-App: Anmeldung, Schluessel, Abmelden und Grenzen. */
import { createDecipheriv, createVerify, generateKeyPairSync, randomBytes } from "node:crypto";
import { readdir } from "node:fs/promises";
import { createServer } from "node:http";
import { addDate, berlinDate, isoWeek, weekDate } from "../src/lib/berlin";
import type { TestContext } from "./permissions";

/** Nachgestelltes Firebase: prueft die Anmeldung des Servers und schreibt alles mit, was Google zu sehen bekaeme. */
const FIREBASE_PORT = 55461, google = "http://127.0.0.1:" + FIREBASE_PORT;
const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
export const firebaseEnv = {
  FIREBASE_SERVICE_ACCOUNT: Buffer.from(JSON.stringify({ project_id: "test-projekt", client_email: "server@test-projekt.invalid", private_key: pair.privateKey.export({ type: "pkcs8", format: "pem" }), token_uri: google + "/token" })).toString("base64"),
  FIREBASE_APP_ID: "1:123456789:android:abcdef0123456789", FIREBASE_API_KEY: "oeffentlicher-testwert", FIREBASE_API_URL: google,
};
const seen: { path: string; authorization?: string; body: string }[] = [];
export function startFirebase() {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => { body += d; }).on("end", () => {
      const answer = (status: number, data: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
      seen.push({ path: req.url!, authorization: req.headers.authorization, body });
      if (req.url === "/token") {
        const [head, claim, signature] = (new URLSearchParams(body).get("assertion") ?? "").split(".");
        const valid = createVerify("RSA-SHA256").update(head + "." + claim).verify(pair.publicKey, signature, "base64url") && JSON.parse(Buffer.from(claim, "base64url").toString()).scope.endsWith("/firebase.messaging");
        return valid ? answer(200, { access_token: "zugang", expires_in: 3600 }) : answer(400, {});
      }
      if (body.includes("entfernte-app")) return answer(404, { error: { details: [{ errorCode: "UNREGISTERED" }] } });
      answer(200, { name: "ok" });
    });
  });
  server.listen(FIREBASE_PORT, "127.0.0.1").unref();
}
const pushes = (token: string) => seen.filter((s) => s.path === "/v1/projects/test-projekt/messages:send").map((s) => ({ ...s, message: JSON.parse(s.body).message })).filter((s) => s.message.fid === token);
/** Entschluesseln wie die App: 12 Byte Startwert, Text, 16 Byte Pruefsumme. */
function open(n: string, key: string) {
  const data = Buffer.from(n, "base64"), d = createDecipheriv("aes-256-gcm", Buffer.from(key, "base64"), data.subarray(0, 12));
  d.setAuthTag(data.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(data.subarray(12, -16)), d.final()]).toString("utf8"));
}
async function until(test: () => boolean) { for (let i = 0; i < 40 && !test(); i++) await new Promise((r) => setTimeout(r, 500)); return test(); }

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

  await everyday(t, call, one.data.token, two.data.token);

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

/** Einspringen, Urlaub, Stempeln und Push - alles ueber den Schluessel der App. */
async function everyday(t: TestContext, call: (path: string, method: string, token?: string, data?: unknown) => Promise<{ status: number; data: any }>, clara: string, second: string) {
  const { check, users } = t, admin = new t.Session();
  await admin.login(users.foreign.email);
  const start = async () => (await call("/api/app/start", "GET", clara)).data;

  // Push einrichten
  const first = await start(), key = randomBytes(32).toString("base64"), address = "handy-von-clara-0123456789";
  check(first.push.senderId === "123456789" && first.push.projectId === "test-projekt" && !JSON.stringify(first).includes("PRIVATE KEY") && !JSON.stringify(first).includes("client_email"), "app gets the public Firebase values only");
  check((await call("/api/app/push", "PUT", clara, { token: address, key: "zu-kurz" })).status === 400, "push needs a full key");
  const browser = new t.Session();
  await browser.login(users.apoC.email);
  await browser.request("/api/app/push", "PUT", { token: address, key }, 403);
  await call("/api/me/notifications", "PATCH", clara, { push: false });
  await call("/api/app/push", "PUT", clara, { token: address, key });
  check((await browser.request("/api/me/notifications")).push === false, "a renewed address does not switch notifications on");
  check((await call("/api/app/push", "PUT", clara, { token: address, key, enable: true })).status === 200 && (await browser.request("/api/me/notifications")).push === true, "notifications can be switched on in the app");
  check(!JSON.stringify([await browser.request("/api/me/phones"), await browser.request("/api/me/notifications")]).includes(key), "push keys are never shown again");
  const probe = (await call("/api/me/notifications", "POST", clara, { test: true })).data;
  check(probe.reached === 1 && probe.thisPhone && (await start()).pushReady && !first.pushReady && pushes(address).some((p) => open(p.message.data.n, key).title === "Es klappt" && open(p.message.data.n, key).link === "/dashboard?probe=1"), "test message reaches the phone");
  await call("/api/app/push", "PUT", second, { token: "entfernte-app-9876543210", key });
  const lost = (await call("/api/me/notifications", "POST", second, { test: true })).data;
  check(lost.reached === 1 && lost.thisPhone === false && !(await call("/api/app/start", "GET", second)).data.pushReady && (await start()).pushReady, "a phone learns that Google does not know it, even if another device was reached");
  check((await browser.request("/api/me/notifications", "POST", { test: true })).thisPhone === undefined, "browsers get no answer about a phone");

  // Einspringen
  const week = isoWeek(addDate(berlinDate(), 21)), monday = weekDate(week.year, week.weekNumber);
  const branch = (await admin.request("/api/branches")).branches.find((b: any) => b.name === "Rosen-Apotheke");
  const plan = (await admin.request("/api/schedules?kw=" + week.weekNumber + "&year=" + week.year + "&standort=" + branch.id)).schedule;
  const make = async (dayOfWeek: number, more = {}) => (await admin.request("/api/shifts", "POST", { scheduleId: plan.id, dayOfWeek, shiftFrom: "08:00", shiftTo: "16:00", maxEmployees: 1, pauseValue: 30, requiredQualifications: ["Apotheker"], ...more })).shifts[0];
  const mon = await make(1), wed = await make(3, { shiftFrom: "20:00", shiftTo: "08:00", kind: "NIGHT_DUTY" });
  await admin.request("/api/schedules/" + plan.id, "PATCH", { isPublic: true });
  for (const s of [mon, wed]) await admin.request("/api/shifts/" + s.id + "/replacements", "POST", { mode: "ask", userIds: [users.apoC.id] });
  const merged = (await admin.request("/api/schedules?kw=" + week.weekNumber + "&year=" + week.year)).schedule.shifts.map((s: any) => s.id);
  check(merged.includes(mon.id) && merged.includes(wed.id), "week view without a location shows all shifts to the management");
  const { offers } = await start();
  check(offers.length === 2 && offers[0].date === monday && offers[0].from === "08:00" && offers[0].branch.name === "Rosen-Apotheke" && !offers[0].endsNextDay && offers[1].endsNextDay && offers[1].nightDuty, "app shows requests to step in");
  check(await until(() => pushes(address).some((p) => open(p.message.data.n, key).title === "Kannst du einspringen?")), "request to step in reaches the phone");
  const raw = JSON.stringify(seen);
  check(!raw.includes("einspringen") && !raw.includes("Rosen") && !raw.includes(users.apoC.firstName) && !raw.includes(users.apoC.email), "Google sees neither text nor names");
  check(pushes(address).every((p) => p.authorization === "Bearer zugang" && Object.keys(p.message.data).join() === "n" && !p.message.notification && p.message.android.priority === "HIGH"), "push carries nothing but the sealed text");
  check(new Set(pushes(address).map((p) => p.message.data.n.slice(0, 16))).size === pushes(address).length, "every message is sealed with a fresh nonce");
  check((await call("/api/offers/" + offers[0].id, "PATCH", clara, { accept: true })).status === 200 && (await call("/api/offers/" + offers[1].id, "PATCH", clara, { accept: false })).status === 200, "requests can be answered in the app");
  const after = await start();
  check(!after.offers.length && after.shifts.some((s: any) => s.id === mon.id && s.confirmed) && !after.shifts.some((s: any) => s.id === wed.id), "accepted shift appears in the own plan");
  check((await call("/api/offers/" + offers[0].id, "PATCH", clara, { accept: true })).status === 409, "a request is answered only once");

  // Tauschen
  const swapOf = async () => (await start()).shifts.find((s: any) => s.id === mon.id).swap;
  check(await swapOf() === null && (await call("/api/mod-requests", "POST", clara, { shiftId: mon.id, kind: "SWAP" })).status === 200, "a shift can be offered for swapping in the app");
  const swap = await swapOf();
  check(swap.id && swap.taken === false && (await call("/api/mod-requests", "POST", clara, { shiftId: mon.id, kind: "SWAP" })).status === 409, "app shows the open swap offer");
  check((await call("/api/mod-requests/" + swap.id, "DELETE", clara)).status === 200 && await swapOf() === null, "swap offer can be withdrawn in the app");

  // Urlaub
  const own = (await call("/api/app/absences", "GET", clara)).data, year = Number(berlinDate().slice(0, 4));
  check(own.categories[0].vacation && own.vacation[0].year === year && own.vacation[0].total === 10 && own.absences.length === 1 && own.absences[0].status === "APPROVED", "app shows own absences and vacation account");
  const from = addDate(monday, 7), to = addDate(monday, 8), impact = await call(`/api/absences/impact?userId=${first.userId}&from=${from}&to=${to}&categoryId=${own.categories[0].id}`, "GET", clara);
  check(impact.data.vacation[0].days > 0 && impact.data.vacation[0].after === impact.data.vacation[0].before - impact.data.vacation[0].days && !impact.data.others.length, "app shows what a request costs");
  check((await call("/api/absences", "POST", clara, { userId: first.userId, categoryId: own.categories[0].id, dateFrom: from, dateTo: to, status: "APPROVED" })).data.absence.status === "PENDING", "nobody approves their own request in the app");
  const pending = (await call("/api/app/absences", "GET", clara)).data.absences.find((x: any) => x.from === from);
  check(pending.to === to && pending.status === "PENDING", "request is listed as open");
  await admin.request("/api/absences/" + pending.id, "PATCH", { status: "APPROVED" });
  check(await until(() => pushes(address).some((p) => { const n = open(p.message.data.n, key); return n.title === "Abwesenheitsantrag genehmigt" && n.link === `/employees/absences?ansicht=monat&monat=${from.slice(5, 7)}-${from.slice(0, 4)}#abwesenheit-${pending.id}`; })), "decision reaches the phone");
  check((await start()).news[0].title === "Abwesenheitsantrag genehmigt", "decision on an absence reaches the open app");
  check((await call("/api/absences/" + pending.id, "DELETE", clara)).status === 400, "approved vacation cannot be withdrawn");
  const again = (await call("/api/absences", "POST", clara, { userId: first.userId, categoryId: own.categories[0].id, dateFrom: addDate(from, 7), dateTo: addDate(from, 7) })).data.absence;
  check((await call("/api/absences/" + again.id, "DELETE", clara)).status === 200, "open request can be withdrawn");

  // Stempeln
  const stamp = (action: string) => call("/api/time/watch", "POST", clara, { action });
  check(first.clock === null && (await stamp("STOP")).status === 404, "nothing to stop before clocking in");
  await stamp("START");
  await new Promise((r) => setTimeout(r, 2100));
  const running = (await start()).clock;
  check(running.workedSeconds >= 2 && running.workedSeconds < 60 && !running.paused && /^\d\d:\d\d$/.test(running.from), "app shows the running clock");
  check((await stamp("START")).status === 409, "clocking in twice is refused");
  await stamp("PAUSE");
  const paused = (await start()).clock;
  await new Promise((r) => setTimeout(r, 2100));
  const later = (await start()).clock;
  check(later.paused && Math.abs(later.workedSeconds - paused.workedSeconds) <= 1 && later.breakSeconds >= 2, "break does not count as work");
  await stamp("RESUME");
  check((await stamp("STOP")).status === 200 && (await start()).clock === null, "clocking out ends the clock");

  // Adresse wandert, verfaellt und endet mit der Abmeldung
  await call("/api/app/push", "PUT", second, { token: address, key });
  const count = pushes(address).length;
  await call("/api/me/notifications", "POST", clara, { test: true });
  check(pushes(address).length === count + 1, "one phone gets every message only once");
  await call("/api/app/push", "PUT", clara, { token: "entfernte-app-0123456789", key });
  check((await call("/api/me/notifications", "POST", clara, { test: true })).data.reached === 1 && (await call("/api/me/notifications", "POST", clara, { test: true })).data.reached === 1 && pushes("entfernte-app-0123456789").length === 1, "removed apps are forgotten");
  await call("/api/app/push", "DELETE", second);
  check((await call("/api/me/notifications", "POST", clara, { test: true })).data.reached === 0, "notifications can be switched off per phone");
}
