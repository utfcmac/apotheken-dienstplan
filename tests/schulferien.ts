/* eslint-disable @typescript-eslint/no-explicit-any */
/** Schulferien mehrerer Bundeslaender: Antwort lesen, laden, Ausfall, Import - in der zweiten Organisation. */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { berlinDate } from "../src/lib/berlin";
import { doppelteFerien, ferienAm, leseFerien } from "../src/lib/schulferien";
import type { TestContext } from "./permissions";

/** Nachgestellter Feriendienst in der Form von OpenHolidays (GET /SchoolHolidays). Schreibt jede Anfrage mit. */
const PORT = 55462;
export const ferienEnv = { SCHOOL_HOLIDAYS_API_URL: "http://127.0.0.1:" + PORT };
const seen: { url: string; headers: string }[] = [], down = new Set<string>();
let shift = 0;
const entry = (state: string, name: string, startDate: string, endDate: string, more = {}) => ({ id: state + startDate, startDate, endDate, type: "School", name: [{ language: "DE", text: name }], regionalScope: "Regional", temporalScope: "FullDay", nationwide: false, subdivisions: [{ code: "DE-" + state, shortName: state }], ...more });
const island = { comment: [{ language: "DE", text: "Inseln Sylt, Föhr, Amrum, Helgoland und die Halligen" }], tags: ["Exception"] };
const answer = (state: string, y: string): unknown[] => ({
  HH: [entry("HH", "Weihnachtsferien", Number(y) - 1 + "-12-17", y + "-01-02"), entry("HH", "Herbstferien", y + "-10-" + (19 + shift), y + "-10-30")],
  SH: [entry("SH", "Herbstferien", y + "-10-05", y + "-10-24", island), entry("SH", "Herbstferien", y + "-10-12", y + "-10-24")],
  NI: [entry("NI", "Herbstferien", y + "-10-12", y + "-10-24")],
} as Record<string, unknown[]>)[state] ?? [];
export function startFerien() {
  const server = createServer((req, res) => {
    const url = new URL(req.url!, "http://x"), state = url.searchParams.get("subdivisionCode")?.slice(3) ?? "";
    seen.push({ url: req.url!, headers: JSON.stringify(req.headers) });
    res.writeHead(down.has(state) ? 503 : 200, { "Content-Type": "application/json" });
    res.end(down.has(state) ? "{}" : JSON.stringify(answer(state, url.searchParams.get("validFrom")!.slice(0, 4))));
  });
  server.listen(PORT, "127.0.0.1").unref();
}

export function schulferienRuleTests() {
  const ok = (value: unknown, message: string) => { assert.ok(value, message); console.log("PASS: " + message); };
  ok(leseFerien(answer("SH", "2026")).map((f) => f.from).join() === "2026-10-12", "special dates of the islands are left out");
  const mv = [entry("MV", "Winterferien", "2027-02-08", "2027-02-13", { groups: [{ code: "MV-BBS", shortName: "BBS" }] }), entry("MV", "Winterferien", "2027-02-08", "2027-02-19", { groups: [{ code: "MV-ABS", shortName: "ABS" }] }), entry("MV", "Ferientag", "2027-05-07", "2027-05-07", { groups: [{ code: "MV-ABS" }, { code: "MV-BBS" }] })];
  ok(leseFerien(mv).map((f) => f.to).join() === "2027-02-19,2027-05-07", "dates of vocational schools only are left out");
  for (const bad of [{}, [{ startDate: "2027-02-08" }], [entry("HH", "x", "2027-02-09", "2027-02-08")], [entry("HH", "x", "gestern", "2027-02-08")]]) assert.throws(() => leseFerien(bad));
  const show = { laender: ["HH", "SH", "NI"].map((code) => ({ code, kurz: code, name: code })), ferien: ["HH", "NI"].map((region, i) => ({ id: region, region, name: "x", from: i ? "2026-10-12" : "2026-10-19", to: "2026-10-24" })) };
  ok(ferienAm(show, "2026-10-19").join() === "HH,NI" && ferienAm(show, "2026-10-12").join() === "NI" && !ferienAm(show, "2026-10-25").length, "states on holiday are listed per day in the chosen order");
  const p = (name: string, from: string, to: string, region: string | null = null) => ({ id: name + from, name, region, from, to });
  const loaded = [p("Pfingstferien", "2027-05-07", "2027-05-14", "HH"), p("Himmelfahrt", "2027-05-07", "2027-05-07", "SH"), p("Osterferien", "2027-03-22", "2027-04-03", "NI")];
  const found = (...own: ReturnType<typeof p>[]) => doppelteFerien(own, loaded).map((d) => d.eintrag.name + ">" + d.geladen.region).join();
  ok(found(p("Pfingstferien Hamburg 2027", "2027-05-07", "2027-05-15"), p("Ostern", "2027-03-20", "2027-04-04")) === "Pfingstferien Hamburg 2027>HH,Ostern>NI", "older entries that differ by a few days count as duplicates");
  ok(!found(p("Osterferien Hamburg", "2027-03-22", "2027-04-03"), p("Osterferien Sachsen", "2027-03-22", "2027-04-03")), "an entry that names another state is no duplicate");
  ok(!found(p("Betriebsferien", "2027-05-10", "2027-05-12"), p("Projektwoche", "2027-06-07", "2027-06-11"), p("Pfingstferien", "2027-05-07", "2027-05-14", "HH")), "own entries and entries with a state stay untouched");
}

export async function schulferienTests(t: TestContext) {
  const { check, users } = t, admin = new t.Session(), staff = new t.Session(), other = new t.Session();
  await admin.login(users.foreign.email);
  await staff.login(users.apoA.email);
  await other.login(users.admin.email);
  const y = berlinDate().slice(0, 4), path = "/api/school-holidays";
  const year = async (s = admin, of = y) => (await s.request("/api/absences/overview?year=" + of)).schulferien;
  const own = async (of = y) => (await year(admin, of)).ferien.filter((f: any) => f.region);

  await staff.request(path, "GET", undefined, 403);
  await staff.request(path, "PUT", { states: ["SH"], auto: true }, 403);
  await staff.request(path, "POST", undefined, 403);
  await admin.request(path, "PUT", { states: ["XX"], auto: true }, 400);
  await admin.request(path, "PUT", { states: ["BW", "BY", "BE", "BB", "HB"], auto: true }, 400);
  await admin.request(path, "POST", undefined, 400);

  // Das Hauptland kommt aus den Feiertagen, weitere Laender aendern daran nichts.
  await admin.request("/api/settings", "PATCH", { holidayCountry: "DE", holidayState: "HH" });
  check((await admin.request(path)).main === "HH" && (await own()).every((f: any) => f.region === "HH") && (await own()).length === 2, "main state loads its school holidays");
  const holidays = JSON.stringify((await admin.request("/api/holidays?year=" + y)).holidays);
  check((await admin.request(path, "PUT", { states: ["NI", "SH"], auto: true })).failed.length === 0, "further states can be chosen");
  check(JSON.stringify((await admin.request("/api/holidays?year=" + y)).holidays) === holidays, "public holidays follow the main state only");
  const all = await year();
  check(all.laender.filter((l: any) => l.code).map((l: any) => l.code).join() === "HH,NI,SH" && all.ferien.filter((f: any) => f.region).length === 4, "every state has its own row, main state first");
  check((await year(staff)).ferien.length === all.ferien.length && !(await year(other)).ferien.length, "staff sees school holidays, other companies do not");
  const branch = (await admin.request("/api/branches")).branches[0].id, month = await admin.request(`/api/branches/${branch}/month?monat=${y}-10`);
  check(month.schulferien.laender.length >= 3 && month.schulferien.ferien.map((f: any) => f.region).sort().join() === "HH,NI,SH", "month plan carries the school holidays");
  const asked = seen.map((s) => new URL(s.url, "http://x"));
  check(asked.length > 0 && asked.every((u) => u.pathname === "/SchoolHolidays" && [...u.searchParams.keys()].join() === "countryIsoCode,subdivisionCode,languageIsoCode,validFrom,validTo"), "service gets only state and time range");
  check(!/cookie|authorization|referer|dienstplan|rosen/i.test(JSON.stringify(seen)), "service learns nothing about company or people");

  // Neu laden ersetzt, Ausfall behaelt
  shift = 1;
  await admin.request(path, "POST");
  check((await own()).length === 4 && (await own()).some((f: any) => f.region === "HH" && f.from === y + "-10-20"), "loading again replaces dates without duplicates");
  down.add("SH");
  shift = 2;
  check((await admin.request(path, "POST")).failed.join() === "SH" && !!(await admin.request(path)).failedAt, "a failed state is reported");
  check((await own()).some((f: any) => f.region === "SH") && (await own()).some((f: any) => f.from === y + "-10-21"), "last known dates stay visible while others are refreshed");
  down.clear();
  await Promise.all([admin.request(path, "POST"), admin.request(path, "POST")]);
  check((await own()).length === 4 && !(await admin.request(path)).failedAt, "simultaneous loading creates no duplicates");

  // Kalenderdatei als Ersatz
  const ics = (from: string, to: string) => `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Ferien Import\r\nDTSTART;VALUE=DATE:${from}\r\nDTEND;VALUE=DATE:${to}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
  check((await admin.request("/api/periods", "POST", { ics: ics(y + "1012", y + "1025"), region: "SH" })).created === 0, "import skips dates that are already loaded");
  check((await admin.request("/api/periods", "POST", { ics: ics(y + "0301", y + "0306"), region: "SH" })).created === 1, "import works for a chosen state");
  await admin.request("/api/periods", "POST", { ics: ics(y + "0301", y + "0306"), region: "XX" }, 400);
  await admin.request(path, "POST");
  check((await own()).some((f: any) => f.region === "SH" && f.name === "Ferien Import"), "loading keeps imported dates");
  const automatic = (await admin.request("/api/periods")).periods.find((p: any) => p.automatic);
  await admin.request("/api/periods", "DELETE", { id: automatic.id }, 404);

  // Gesammelt entfernen: nur eigene Eintraege des eigenen Betriebs
  for (const n of ["Alt 1", "Alt 2", "Bleibt"]) await admin.request("/api/periods", "POST", { kind: "SCHOOL_HOLIDAY", name: n, from: y + "-10-1" + (n === "Alt 2" ? 3 : 2), to: y + "-10-24" });
  const olds = (await admin.request("/api/periods")).periods.filter((p: any) => p.name.startsWith("Alt")).map((p: any) => p.id);
  await staff.request("/api/periods", "DELETE", { ids: olds }, 403);
  await other.request("/api/periods", "DELETE", { ids: olds }, 404);
  await admin.request("/api/periods", "DELETE", { ids: [] }, 400);
  check((await admin.request("/api/periods", "DELETE", { ids: [...olds, automatic.id] })).deleted === olds.length, "several own entries are removed at once, loaded dates are not");

  // Abwaehlen und Hauptland wechseln
  await admin.request(path, "PUT", { states: ["SH"], auto: false });
  const before = seen.length;
  await admin.request(path, "POST", undefined, 400);
  check(!(await own()).some((f: any) => f.region === "NI") && (await own()).some((f: any) => f.region === "HH") && seen.length === before, "without automatic loading nothing is requested and dates stay");
  await admin.request(path, "PUT", { states: ["SH"], auto: true });
  await admin.request("/api/settings", "PATCH", { holidayState: "NI" });
  const moved = await year();
  check(moved.laender.filter((l: any) => l.code).map((l: any) => l.code).join() === "NI,SH" && !moved.ferien.some((f: any) => f.region === "HH"), "a new main state replaces the old one");
  await admin.request(path, "PUT", { states: [], auto: true });
  await admin.request("/api/settings", "PATCH", { holidayState: "" });
  check(!(await admin.request("/api/periods")).periods.some((p: any) => p.automatic), "without any state no loaded dates remain");
}
