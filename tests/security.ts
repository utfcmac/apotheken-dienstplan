/** Sicherheitspruefungen vom 25. und 26.12.2026: zu jedem Fund ein Test, der den Angriff nachstellt. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { request as rawRequest } from "node:http";
import { createConnection } from "node:net";
import { addDate, berlinDate, validDate } from "../src/lib/berlin";
import { clientAddress } from "../src/lib/client-address";
import { attemptSucceeded, loginLimits, startAttempt } from "../src/lib/login-throttle";
import { isOwnOrigin } from "../src/lib/origin";
import { leseFerien } from "../src/lib/schulferien";
import { configProblem } from "../src/lib/setup";
import { clockEnd } from "../src/lib/time-service";
import { decode, mails } from "./replacement";
import type { TestContext } from "./permissions";

export async function securityTests(t: TestContext) {
  const { check, users, password } = t;
  const login = async (name: string) => { const s = new t.Session(); await s.login(users[name].email); return s; };
  const until = async (condition: () => boolean) => { for (let i = 0; i < 100 && !condition(); i++) await new Promise((r) => setTimeout(r, 150)); return condition(); };
  const send = (path: string, method: string, cookie = "", data?: unknown, headers: Record<string, string> = {}) =>
    fetch(t.base + path, { method, redirect: "manual", headers: { Cookie: cookie, "Content-Type": "application/json", ...headers }, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });

  // --- Passwort-Sperre ----------------------------------------------------
  const guess = (address: string) => startAttempt(loginLimits("opfer@example.org", address));
  check(Array.from({ length: 6 }, () => guess("1.1.1.1")).filter(Boolean).length === 5, "five attempts per account and address, counted before the password is checked");
  check(guess("2.2.2.2"), "wrong attempts of strangers do not lock the owner of the account out");
  attemptSucceeded(loginLimits("opfer@example.org", "1.1.1.1"));
  check(guess("1.1.1.1"), "a correct login clears the own counter");
  const burst = await Promise.all(Array.from({ length: 12 }, () => send("/api/app/login", "POST", "", { email: users.secStaff.email, password: "falsch", device: "Test" })));
  check(burst.filter((r) => r.status === 401).length <= 5 && burst.some((r) => r.status === 429), "simultaneous guesses do not get past the lock");
  check(clientAddress("172.18.0.2", { "x-forwarded-for": "9.9.9.9, 5.6.7.8" }) === "5.6.7.8" && clientAddress("5.6.7.8", { "x-forwarded-for": "9.9.9.9" }) === "5.6.7.8", "caller cannot invent an address");
  check(clientAddress("2001:db8:1:2:a::1", {}) === clientAddress("2001:db8:1:2:b::7", {}), "one IPv6 connection counts as one address");

  // --- Start und Ersteinrichtung ------------------------------------------
  check(configProblem({ AUTH_SECRET: "CHANGE_ME_ZUFALLSWERT_MIN_32_ZEICHEN" } as any) && configProblem({ AUTH_SECRET: "kurz" } as any) && configProblem({} as any) && !configProblem({ AUTH_SECRET: "x".repeat(44) } as any), "server refuses missing, short and example secrets");
  check((await send("/api/auth/register", "POST", "", { email: "fremd@example.org", password, firstName: "A", lastName: "B", companyName: "C" })).status === 403, "registration is closed once a business exists");

  // --- Konten der Administration ------------------------------------------
  const owner = await login("secOwner"), admin = await login("secAdmin"), second = await login("secAdmin2");
  const target = "/api/employees/" + users.secAdmin2.memberId, ownerPath = "/api/employees/" + users.secOwner.memberId;
  await admin.request(target + "/role", "PATCH", { role: "EMPLOYEE" }, 403);
  await admin.request(target, "PATCH", { email: "uebernahme@example.org" }, 403);
  await admin.request(target, "PATCH", { isActive: false }, 403);
  await admin.request(target, "DELETE", undefined, 403);
  await admin.request(target + "/invite", "POST", undefined, 403);
  await admin.request(ownerPath, "PATCH", { email: "uebernahme@example.org" }, 403);
  await admin.request(ownerPath, "DELETE", undefined, 400);
  const seen = await admin.request(target);
  check(!seen.permissions.admin && !seen.permissions.editContact && !seen.permissions.invite, "administrators get no controls for other administrators");
  check((await owner.request(target)).permissions.admin, "the owner manages administrators");
  const fresh = (await admin.request("/api/employees", "POST", { employees: [{ firstName: "Nele", lastName: "Neu", email: "nele@dienstplan-test.invalid", role: "ADMIN" }] }, 201)).members[0];
  await admin.request("/api/employees/" + fresh.id + "/invite", "POST", undefined, 403);
  check(!(await admin.request("/api/employees/" + fresh.id)).permissions.invite && (await owner.request("/api/employees/" + fresh.id)).permissions.invite, "only the owner invites administrators");
  check((await owner.request("/api/employees/" + fresh.id + "/invite", "POST")).url.includes("/activate?token="), "the owner gets the invitation link");
  await owner.request(target + "/role", "PATCH", { role: "MANAGER" });
  check((await second.request("/api/messages")).messages.some((m: any) => m.subject === "Deine Rolle wurde geändert"), "people learn about a changed role");
  await owner.request(target + "/role", "PATCH", { role: "ADMIN" });

  // --- Eigene E-Mail-Adresse ----------------------------------------------
  const ownPath = "/api/employees/" + users.secAdmin.memberId;
  await admin.request(ownPath, "PATCH", { email: "neu-admin@dienstplan-test.invalid" }, 403);
  await admin.request(ownPath, "PATCH", { email: "neu-admin@dienstplan-test.invalid", password: "falsch" }, 403);
  await admin.request(ownPath, "PATCH", { email: "neu-admin@dienstplan-test.invalid", password });
  check((await admin.request("/api/me")).user.email === "neu-admin@dienstplan-test.invalid", "own address changes only with the current password");

  // --- Abwesenheiten waehrend der Genehmigung -----------------------------
  const staff = await login("secMobile"), categoryId = (await admin.request("/api/absences/categories", "POST", { name: "Urlaub", color: "#336699", isPaid: true }, 201)).category.id;
  const from = addDate(berlinDate(), 40);
  const absence = (await staff.request("/api/absences", "POST", { userId: users.secMobile.id, categoryId, dateFrom: from, dateTo: from }, 201)).absence;
  const shown = (await admin.request("/api/absences")).absences.find((x: any) => x.id === absence.id);
  await staff.request("/api/absences/" + absence.id, "PATCH", { dateTo: addDate(from, 20) });
  await admin.request("/api/absences/" + absence.id, "PATCH", { status: "APPROVED", updatedAt: shown.updatedAt }, 409);
  const current = (await admin.request("/api/absences")).absences.find((x: any) => x.id === absence.id);
  check(current.status === "PENDING", "a request changed meanwhile is not approved unseen");
  await admin.request("/api/absences/" + absence.id, "PATCH", { status: "APPROVED", updatedAt: current.updatedAt });
  await staff.request("/api/absences/" + absence.id, "PATCH", { dateTo: addDate(from, 30) }, 400);
  await staff.request("/api/absences/" + absence.id, "DELETE", undefined, 400);
  await staff.request("/api/absences", "POST", { userId: users.secMobile.id, categoryId, dateFrom: from, dateTo: addDate(from, 1200) }, 400);
  check(!validDate("9999-01-01") && !validDate("1200-01-01") && validDate("2027-02-28"), "dates stay within plausible years");

  // --- Arbeitszeiten ------------------------------------------------------
  const past = addDate(berlinDate(), -2), record = (data: object, status: number) => staff.request("/api/time", "POST", { userId: users.secMobile.id, type: "MANUAL_DURATION", date: past, durationHours: 0, durationMinutes: 0, ...data }, status);
  await record({ durationHours: 25 }, 400);
  await record({ date: addDate(berlinDate(), 1), durationHours: 8 }, 400);
  const booked = (await record({ durationHours: 20 }, 201)).record;
  await record({ durationHours: 5 }, 400);
  await staff.request("/api/time/" + booked.id, "PATCH", { durationHours: 30, reason: "Test der Grenze" }, 400);
  await staff.request("/api/time/" + booked.id, "PATCH", { date: addDate(berlinDate(), 3), reason: "Test der Grenze" }, 400);
  const both = await Promise.all([1, 2].map(() => send("/api/time", "POST", staff.cookie(), { type: "MANUAL", userId: users.secMobile.id, date: addDate(past, -1), timeFrom: "08:00", timeTo: "12:00" })));
  check(both.filter((r) => r.status === 201).length === 1, "the same hours cannot be booked twice at once");

  // Vergessene Stempeluhr
  const at = (day: string, time: string) => new Date(day + "T" + time + ":00+01:00"), clock = { id: "u", organizationId: "o", userId: "p", type: "WATCH", date: new Date("2026-12-01"), timeFrom: "08:00", timeTo: null, startedAt: at("2026-12-01", "08:00"), endedAt: null, breakSeconds: 0, pauseStartedAt: null, durationHours: null, durationMinutes: null };
  const entry = (day: string, timeFrom: string | null, timeTo: string | null, hours = 0) => ({ ...clock, id: day + timeFrom, type: timeFrom ? "MANUAL" : "MANUAL_DURATION", date: new Date(day), timeFrom, timeTo, startedAt: null, durationHours: hours });
  const stop = async (now: Date, others: object[] = [], more: object = {}) => { const e = await clockEnd({ timeRecord: { findMany: async () => others } } as any, { ...clock, ...more } as any, now); return { minutes: (e.endedAt.getTime() - clock.startedAt.getTime()) / 60000 - e.breakSeconds / 60, shortened: e.shortened }; };
  const usual = await stop(at("2026-12-01", "16:30"), [], { breakSeconds: 1800 }), forgotten = await stop(at("2026-12-06", "08:00"));
  check(usual.minutes === 480 && !usual.shortened, "a normal day counts in full");
  check(forgotten.minutes === 1439 && forgotten.shortened, "a forgotten clock counts at most one day");
  check((await stop(at("2026-12-06", "08:00"), [entry("2026-12-02", "07:00", "15:00")])).minutes === 1380 && (await stop(at("2026-12-01", "18:00"), [entry("2026-12-01", "14:00", "18:00")])).minutes === 360, "the clock ends where the next entry begins");
  check((await stop(at("2026-12-06", "08:00"), [entry("2026-12-01", null, null, 20)])).minutes === 240 && (await stop(at("2026-12-06", "08:00"), [entry("2026-12-01", null, null, 24)])).minutes === 0, "clock and other entries stay within 24 hours a day");
  check((await stop(at("2026-12-06", "08:00"), [], { pauseStartedAt: at("2026-12-01", "12:00") })).minutes === 240, "a forgotten break does not count as work");
  await staff.request("/api/time/watch", "POST", { action: "START" });
  await staff.request("/api/time", "POST", { type: "MANUAL", userId: users.secMobile.id, date: berlinDate(), timeFrom: "00:00", timeTo: "23:59" }, 409);
  await staff.request("/api/time", "POST", { type: "MANUAL", userId: users.secMobile.id, date: addDate(past, -2), timeFrom: "08:00", timeTo: "12:00" }, 201);
  check(!(await staff.request("/api/time/watch", "POST", { action: "STOP" })).hint, "clocking out in time needs no hint");

  // --- Gruende bleiben im Dienstplan --------------------------------------
  await staff.request("/api/time/" + booked.id, "PATCH", { durationHours: 8, reason: "Geheimgrund Migraene" });
  check(await until(() => mails.some((m) => decode(m).includes("Zeitkorrektur zur Freigabe") && decode(m).includes("Zeitbuchung vom"))), "corrections are announced by e-mail with the day");
  const correction = (await admin.request("/api/time/corrections")).corrections.find((c: any) => c.reason.includes("Geheimgrund"));
  await admin.request("/api/time/corrections", "PATCH", { id: correction.id, status: "DECLINED" });
  check(await until(() => mails.some((m) => decode(m).includes("Zeitkorrektur abgelehnt"))) && !mails.map(decode).join("").includes("Geheimgrund"), "e-mails never contain the reason of a correction");

  // --- Nachrichten --------------------------------------------------------
  const message = (await admin.request("/api/messages", "POST", { subject: "Beleg", body: "Bitte aufheben", recipientIds: [users.secMobile.id] }, 201)).message;
  await admin.request("/api/messages/" + message.id, "DELETE");
  check(!(await admin.request("/api/messages?folder=sent")).messages.some((m: any) => m.id === message.id) && (await staff.request("/api/messages/" + message.id)).message !== null, "senders delete only their own copy");
  await admin.request("/api/messages/" + message.id, "GET", undefined, 404);
  await staff.request("/api/messages/" + message.id, "DELETE");
  await staff.request("/api/messages/" + message.id, "GET", undefined, 404);
  const [binned, kept, shared] = await Promise.all(["Weg", "Bleibt", "Für beide"].map(async (subject) => (await admin.request("/api/messages", "POST", { subject, body: "Test", recipientIds: subject === "Für beide" ? [users.secMobile.id, users.secAdmin2.id] : [users.secMobile.id] }, 201)).message.id as string));
  for (const id of [binned, shared]) await staff.request("/api/messages/" + id, "PATCH", { isDeleted: true });
  await admin.request("/api/messages/" + binned, "DELETE");
  await second.request("/api/messages", "DELETE", { ids: [binned, kept, shared] }, 404);
  check((await staff.request("/api/messages?folder=trash")).messages.length === 2, "nobody empties the trash of others");
  check((await staff.request("/api/messages", "DELETE", { ids: [binned, kept, shared] })).deleted === 2 && (await staff.request("/api/messages?folder=trash")).messages.length === 0, "emptying the trash removes its messages");
  await staff.request("/api/messages/" + shared, "GET", undefined, 404);
  check((await staff.request("/api/messages")).messages.some((m: any) => m.id === kept), "emptying the trash leaves the inbox alone");
  check((await second.request("/api/messages")).messages.some((m: any) => m.id === shared) && (await admin.request("/api/messages?folder=sent")).messages.some((m: any) => m.id === shared), "other people keep their copy");
  await staff.request("/api/messages/" + shared, "PATCH", { isDeleted: false }, 404);
  await staff.request("/api/messages/" + shared + "/reply", "POST", { body: "Nein" }, 404);
  check(![...(await staff.request("/api/messages")).messages, ...(await staff.request("/api/messages?folder=trash")).messages].some((m: any) => m.id === shared), "a finally deleted message cannot be restored");
  await admin.request("/api/messages/" + kept, "GET");
  await staff.request("/api/messages/" + kept);
  await staff.request("/api/messages/" + kept, "PATCH", { isDeleted: true });
  await staff.request("/api/messages", "DELETE", { ids: [kept] });
  const receipts = async (id: string) => (await admin.request("/api/messages?folder=sent")).messages.find((m: any) => m.id === id).recipients;
  const readBy = await receipts(kept), unseen = (await receipts(shared)).find((r: any) => r.userId === users.secMobile.id);
  check(readBy.length === 1 && readBy[0].isRead && unseen && !unseen.isRead, "senders still see who got and read a deleted message");
  check((await admin.request("/api/messages/" + kept)).message.recipients[0].isRead && !/removedAt|isDeleted/.test(JSON.stringify(readBy)), "senders do not learn that someone deleted it");
  await admin.request("/api/messages/" + kept, "DELETE");
  await admin.request("/api/messages/" + shared, "DELETE");
  await second.request("/api/messages/" + shared, "DELETE");
  check(await t.countMessages([binned, kept, shared]) === 0, "without any copy the content is gone from the database");

  // --- Mehrere Betriebe ---------------------------------------------------
  await admin.request("/api/employees/" + users.secMobile.memberId, "PATCH", { phone: "0123 456", mobile: "0170 1112223" });
  await admin.request("/api/employees/" + users.secMobile.memberId + "/contacts", "POST", { label: "Notfallkontakt", value: "0151 4445556" }, 201);
  await admin.request("/api/employees/" + users.secMobile.memberId + "/notes", "POST", { text: "Interner Vermerk" }, 201);
  const elsewhere = await login("foreign");
  const joined = (await elsewhere.request("/api/employees", "POST", { employees: [{ firstName: "Egal", lastName: "Egal", email: users.secMobile.email, role: "EMPLOYEE" }] }, 201)).members[0];
  const hidden = [joined, await elsewhere.request("/api/employees/" + joined.id)];
  check(hidden.every((m) => m.user.phone === null && !m.user.mobile && !m.user.contacts?.length) && !/1112223|4445556/.test(JSON.stringify(hidden)), "another business sees no numbers or emergency contacts before the person agreed");
  await elsewhere.request("/api/employees/" + joined.id + "/contacts", "POST", { label: "Fremd", value: "1" }, 403);
  check(!JSON.stringify(await elsewhere.request("/api/employees/" + joined.id + "/notes")).includes("Vermerk"), "notes stay within the business");
  await elsewhere.request("/api/employees/" + joined.id, "PATCH", { email: "uebernahme@example.org" }, 403);
  await elsewhere.request("/api/employees/" + joined.id, "DELETE");
  check((await staff.request("/api/me")).user.id === users.secMobile.id, "leaving one business keeps the access to the other");

  // --- Eigene Antraege ----------------------------------------------------
  const branch = (await admin.request("/api/branches", "POST", { name: "Pruefstandort" })).branch;
  const manager = await login("secManager"), access = "/api/employees/" + users.secManager.memberId + "/access";
  await admin.request(access, "PUT", { kind: "branch", branchId: branch.id, rights: ["VIEW_SCHEDULE", "HANDLE_REQUESTS", "REQUEST_SHIFTS"] });
  const day = addDate(berlinDate(), 9), monday = new Date(day).getUTCDay() || 7;
  const { isoWeek } = await import("../src/lib/berlin"), week = isoWeek(day);
  const plan = (await admin.request("/api/schedules?kw=" + week.weekNumber + "&year=" + week.year + "&standort=" + branch.id)).schedule;
  const shift = (await admin.request("/api/shifts", "POST", { scheduleId: plan.id, dayOfWeek: monday, shiftFrom: "08:00", shiftTo: "12:00", maxEmployees: 1, title: "Offen" })).shifts[0];
  await admin.request("/api/schedules/" + plan.id, "PATCH", { isPublic: true });
  // Ein Umzug veroeffentlicht nichts, wo das Recht dazu fehlt.
  const elsewhereBranch = (await admin.request("/api/branches", "POST", { name: "Zweitstandort" })).branch, moved = (await admin.request("/api/shifts", "POST", { scheduleId: plan.id, dayOfWeek: monday, shiftFrom: "14:00", shiftTo: "16:00", maxEmployees: 1 })).shifts[0];
  const rights = (branchId: string, list: string[]) => admin.request(access, "PUT", { kind: "branch", branchId, rights: list }), planOf = async (branchId: string) => (await admin.request("/api/schedules?kw=" + week.weekNumber + "&year=" + week.year + "&standort=" + branchId)).schedule;
  await rights(branch.id, ["VIEW_SCHEDULE", "HANDLE_REQUESTS", "REQUEST_SHIFTS", "EDIT_SHIFTS", "PUBLISH_SCHEDULE"]);
  await rights(elsewhereBranch.id, ["VIEW_SCHEDULE", "EDIT_SHIFTS"]);
  await manager.request("/api/shifts/" + moved.id, "PATCH", { branchId: elsewhereBranch.id });
  check((await planOf(elsewhereBranch.id)).isPublic === false, "moving a shift does not publish a plan without the right to publish");
  await rights(branch.id, ["VIEW_SCHEDULE", "HANDLE_REQUESTS", "REQUEST_SHIFTS"]);

  await manager.request("/api/mod-requests", "POST", { shiftId: shift.id });
  const own = (await manager.request("/api/mod-requests")).requests.find((r: any) => r.shift.id === shift.id);
  check(own && !own.can.decide, "managers get no buttons for their own request");
  await manager.request("/api/mod-requests/" + own.id, "PATCH", { state: "ACCEPTED" }, 403);
  await admin.request("/api/mod-requests/" + own.id, "PATCH", { state: "ACCEPTED" });

  // --- Protokoll ----------------------------------------------------------
  const { entries } = await admin.request("/api/audit");
  check(["Rolle geändert", "Anmeldeadresse geändert", "Rechte am Standort Pruefstandort"].every((x) => entries.some((e: any) => e.action.startsWith(x))) && entries.every((e: any) => !e.actor.startsWith("Extern")), "log shows changes to accounts and rights of the own business");
  await manager.request("/api/audit", "GET", undefined, 403);

  // --- Sitzungen ----------------------------------------------------------
  const stolen = staff.cookie(), calendar = await staff.request("/api/me/calendar", "POST");
  const phone = await (await send("/api/app/login", "POST", "", { email: users.secMobile.email, password, device: "Test" })).json();
  const { csrfToken } = await staff.request("/api/auth/csrf");
  await fetch(t.base + "/api/auth/signout", { method: "POST", redirect: "manual", headers: { Cookie: staff.cookie(), "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrfToken }) });
  check([307, 401].includes((await send("/api/me", "GET", stolen)).status), "a copied login is worthless after signing out");
  const renewal = await send("/api/auth/session", "GET", stolen);
  check(await renewal.json() === null && !renewal.headers.getSetCookie().some((c) => /session-token=[^;]/.test(c)), "a copied login is not renewed after signing out");
  const ics = () => fetch(calendar.url).then((r) => r.status), app = () => send("/api/app/start", "GET", "", undefined, { Authorization: "Bearer " + phone.token }).then((r) => r.status);
  check(await ics() === 200 && await app() === 200, "signing out in one browser keeps the phone and the calendar");
  await admin.request("/api/employees/" + users.secMobile.memberId, "PATCH", { isActive: false });
  await admin.request("/api/employees/" + users.secMobile.memberId, "PATCH", { isActive: true });
  check(await ics() === 404 && await app() === 401, "deactivating ends phone and calendar for good");

  // --- Kopfzeilen und kaputte Anfragen ------------------------------------
  const [one, two] = await Promise.all([send("/login", "GET"), send("/login", "GET")]), policy = one.headers.get("content-security-policy") ?? "";
  const nonce = /'nonce-([^']+)'/.exec(policy)?.[1], html = await one.text();
  check(nonce && policy !== two.headers.get("content-security-policy") && [...html.matchAll(/<script(?![^>]*nonce=)/g)].length === 0 && html.includes(nonce), "every script of a page carries the one-time value");
  check(policy.includes("frame-ancestors 'none'") && one.headers.get("x-frame-options") === "DENY" && one.headers.get("x-content-type-options") === "nosniff" && !one.headers.has("x-powered-by"), "pages carry the protective headers");
  const { hostname, port } = new URL(t.base);
  const raw = (text: string) => new Promise<string>((resolve) => { const s = createConnection(Number(port), hostname, () => s.write(text)); let out = ""; s.on("data", (d) => { out += d; }); s.on("close", () => resolve(out)); s.on("error", () => resolve(out)); setTimeout(() => s.destroy(), 4000); });
  await raw("GET //[ HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n");
  await raw("GET /login HTTP/1.1\r\nHost: x\r\nCookie: authjs.session-token=%E0%A4%A\r\nConnection: close\r\n\r\n");
  await raw("GET /api/ws/?EIO=4&transport=websocket HTTP/1.1\r\nHost: x\r\nCookie: a=%E0%A4%A\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n");
  check((await send("/api/health", "GET")).ok, "malformed requests do not stop the server");
  const status = (headers: Record<string, string>, chunks: string[]) => new Promise<number>((resolve) => { const r = rawRequest(t.base + "/api/auth/activate", { method: "POST", headers }, (res) => { res.resume(); resolve(res.statusCode!); }); r.on("error", () => resolve(0)); for (const c of chunks) r.write(c); r.end(); });
  check(await status({ "Content-Length": String(3 * 1024 * 1024) }, []) === 413 && await status({ "Transfer-Encoding": "chunked" }, ["{}"]) === 411, "oversized requests are refused before they are read");
  const flood = await Promise.all(Array.from({ length: 25 }, () => send("/api/auth/activate", "POST", "", { token: crypto.randomUUID(), password })));
  check(flood.some((r) => r.status === 429), "invented links are limited per address");

  // --- Fremde Seiten ------------------------------------------------------
  const page = { host: "plan.example.org" };
  check(isOwnOrigin(page, []) && isOwnOrigin({ ...page, origin: "https://plan.example.org" }, []) && isOwnOrigin({ host: "app:3000", origin: "https://plan.example.org" }, ["https://plan.example.org"]), "own pages and the app may write");
  check(!isOwnOrigin({ ...page, origin: "https://shop.example.org" }, []) && !isOwnOrigin({ ...page, origin: "null" }, []) && !isOwnOrigin({ ...page, "sec-fetch-site": "same-site" }, []), "neighbouring sites may not");
  const slot = { date: addDate(berlinDate(), 3), timeFrom: "08:00", timeTo: "09:00", available: true };
  check((await send("/api/availability", "POST", manager.cookie(), slot, { Origin: "http://127.0.0.1:9999", "Content-Type": "text/plain" })).status === 403, "changes from another origin are refused");
  check((await send("/api/availability", "POST", manager.cookie(), slot, { Origin: t.base })).status < 300, "changes from the own origin work");
  const upgrade = (origin: string) => raw(`GET /api/ws/?EIO=4&transport=websocket HTTP/1.1\r\nHost: ${hostname}:${port}\r\nOrigin: ${origin}\r\nCookie: ${manager.cookie()}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`);
  const [strange, known] = await Promise.all([upgrade("https://boese.example"), upgrade(t.base)]);
  check(!strange.includes(" 101 ") && known.includes(" 101 "), "live updates only for own pages");
  const dotted = await send("/employees/a.b", "GET", manager.cookie()), icons = await Promise.all(["/sw.js", "/icon-192.png", "/icon.svg", "/favicon.ico", "/apple-touch-icon.png", "/manifest.webmanifest"].map((p) => send(p, "GET")));
  check(dotted.headers.get("content-security-policy")?.includes("nonce-") && icons.every((r) => r.status === 200), "pages with a dot carry the policy, icons need no login");
  const loginPage = await (await send("/login", "GET")).text();
  check(["/favicon.ico", "/icon.svg", "/apple-touch-icon.png"].every((p) => loginPage.includes(`href="${p}"`)), "pages name the icons for tab, bookmark and home screen");

  // --- Mengen und unsinnige Eingaben --------------------------------------
  await manager.request("/api/absences", "POST", { userId: users.secManager.id, categoryId, dateFrom: from, dateTo: from }, 201);
  await manager.request("/api/absences", "POST", { userId: users.secManager.id, categoryId, dateFrom: from, dateTo: from }, 409);
  const many = [];
  for (let i = 0; i < 62; i++) many.push((await send("/api/messages", "POST", manager.cookie(), { subject: "Test", body: "Test", recipientIds: [users.secAdmin.id] })).status);
  check(many.filter((s) => s === 201).length === 60 && many.at(-1) === 429, "messages are limited per person and hour");
  for (const path of ["/api/absences?year=99999999", "/api/holidays?year=99999999", "/api/employees?role=x", "/api/employees?search=%00"]) await admin.request(path, "GET", undefined, 400);
  await manager.request("/api/availability", "POST", { ...slot, note: "a\u0000b" }, 400);
  const year = { startDate: "2027-01-01", endDate: "2027-01-02", type: "School", name: [{ language: "DE", text: "Ferien" }] };
  let refused = false;
  try { leseFerien(Array(501).fill(year)); } catch { refused = true; }
  check(refused && leseFerien([year]).length === 1, "an endless list of holidays is refused");
}
