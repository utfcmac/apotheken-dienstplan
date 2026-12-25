/* eslint-disable @typescript-eslint/no-explicit-any */
/** Ersatzsuche, Benachrichtigungen, Kalender-Abo und Urlaubspruefung - in der zweiten Organisation. */
import { createServer } from "node:net";
import { addDate, berlinDate, isoWeek, weekDate } from "../src/lib/berlin";
import type { TestContext } from "./permissions";

export const SMTP_PORT = 55460;
export const mails: string[] = [];
/** Kleiner Mailserver, der alles annimmt und nur mitschreibt. */
export function startMailServer() {
  const server = createServer((socket) => {
    let data = false, buffer = "", text = "";
    socket.on("error", () => {});
    socket.write("220 test\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk;
      for (let i; (i = buffer.indexOf("\r\n")) >= 0;) {
        const line = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        if (data) { if (line === ".") { data = false; mails.push(text); text = ""; socket.write("250 ok\r\n"); } else text += line + "\n"; continue; }
        text += /^RCPT/i.test(line) ? line + "\n" : "";
        if (/^DATA/i.test(line)) { data = true; socket.write("354 go\r\n"); } else if (/^QUIT/i.test(line)) { socket.end("221 bye\r\n"); } else socket.write("250 ok\r\n");
      }
    });
  });
  server.listen(SMTP_PORT, "127.0.0.1").unref();
  return server;
}
const decode = (mail: string) => Buffer.from(mail.replace(/=\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), "latin1").toString("utf8");
async function until(test: () => boolean) { for (let i = 0; i < 60 && !test(); i++) await new Promise((r) => setTimeout(r, 500)); return test(); }

export async function replacementTests(t: TestContext) {
  const { check, users } = t;
  const login = async (name: string) => { const s = new t.Session(); await s.login(users[name].email); return s; };
  const admin = await login("foreign"), a = await login("apoA"), b = await login("apoB"), c = await login("apoC"), stranger = await login("admin"), pka = await login("pkaD");
  const week = isoWeek(addDate(berlinDate(), 14)), monday = weekDate(week.year, week.weekNumber), day = (n: number) => addDate(monday, n - 1);
  for (const [name, q] of [["apoA", "Apotheker"], ["apoB", "Apotheker"], ["apoC", "Apotheker"], ["pkaD", "PKA"]]) {
    await admin.request("/api/employees/" + users[name].memberId, "PATCH", { qualifications: [q] });
    await admin.request("/api/employees/" + users[name].memberId + "/contracts", "POST", { validFrom: addDate(berlinDate(), -7), hoursPerWeek: 40, workDays: [1, 2, 3, 4, 5] });
    await admin.request("/api/employees/" + users[name].memberId + "/account?year=" + monday.slice(0, 4), "PUT", { balanceStart: addDate(berlinDate(), -7), balanceStartMinutes: name === "apoB" ? 6000 : 0, vacationDays: 10, carryOver: 0 });
  }
  const hours = Object.fromEntries(["1", "2", "3", "4", "5"].map((d) => [d, [["08:00", "18:00"]]]));
  const branch = (await admin.request("/api/branches", "POST", { name: "Rosen-Apotheke", openingHours: hours, rules: [{ qualification: "Apotheker", minCount: 2, days: [1, 2, 3, 4, 5], timeFrom: null, timeTo: null }] })).branch;
  const plan = (await admin.request("/api/schedules?kw=" + week.weekNumber + "&year=" + week.year + "&standort=" + branch.id)).schedule;
  const make = async (dayOfWeek: number) => (await admin.request("/api/shifts", "POST", { scheduleId: plan.id, dayOfWeek, shiftFrom: "08:00", shiftTo: "16:00", maxEmployees: 1, pauseValue: 30, requiredQualifications: ["Apotheker"] })).shifts[0];
  const mon = await make(1), tue = await make(2), wed = await make(3);
  for (const s of [mon, tue]) await admin.request("/api/bookings", "POST", { shiftId: s.id, userId: users.apoA.id });

  // Auswirkung vor der Entscheidung
  const sick = (await admin.request("/api/absences/categories", "POST", { name: "Krankheit", color: "#ef4444", isPaid: true }, 201)).category;
  const holiday = (await admin.request("/api/absences/categories", "POST", { name: "Erholungsurlaub", color: "#22c55e", isPaid: true, isVacation: true }, 201)).category;
  const impact = (s: typeof admin, user: string, from: string, to: string, expected = 200, extra = "") => s.request(`/api/absences/impact?userId=${users[user].id}&from=${from}&to=${to}${extra}`, "GET", undefined, expected);
  const tight = await impact(admin, "apoA", day(1), day(5));
  check(tight.shifts.length === 2 && tight.shortages.length === 1 && tight.shortages[0].left === 2 && tight.shortages[0].need === 2, "impact shows booked shifts and exactly sufficient staffing");
  await admin.request("/api/absences", "POST", { userId: users.apoC.id, categoryId: holiday.id, dateFrom: day(3), dateTo: day(3), status: "APPROVED" }, 201);
  const short = await impact(admin, "apoA", day(1), day(5));
  check(short.shortages[0].left === 1 && short.shortages[0].from === day(3) && short.shortages[0].to === day(3), "shortage names the day on which a pharmacist is missing");
  check(short.others.length === 1 && short.vacation[0].after === short.vacation[0].before - short.vacation[0].days, "impact shows overlapping absences and remaining vacation");
  check((await impact(admin, "pkaD", day(1), day(5))).shortages.length === 0, "absence of other professions does not affect the pharmacist rule");
  await admin.request("/api/periods", "POST", { kind: "BLOCKED", name: "Inventur", from: day(2), to: day(2) });
  const own = await impact(a, "apoA", day(1), day(5));
  check(!own.decides && !own.others.length && !own.shortages.length && own.blocked[0].name === "Inventur", "requesting person sees the blocked period but nothing about others");
  await impact(b, "apoA", day(1), day(5), 404);
  await impact(stranger, "apoA", day(1), day(5), 404);
  await impact(admin, "apoA", day(5), day(1), 400);

  // Ferien-Import und Jahresuebersicht
  const ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Winterferien\r\nDTSTART;VALUE=DATE:" + monday.slice(0, 4) + "0201\r\nDTEND;VALUE=DATE:" + monday.slice(0, 4) + "0206\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
  check((await admin.request("/api/periods", "POST", { ics })).created === 1 && (await admin.request("/api/periods", "POST", { ics })).created === 0, "school holidays import once");
  await a.request("/api/periods", "POST", { kind: "BLOCKED", name: "x", from: day(1), to: day(1) }, 403);
  const year = await admin.request("/api/absences/overview?year=" + day(3).slice(0, 4)), mine = await b.request("/api/absences/overview?year=" + day(3).slice(0, 4));
  check(year.people.length === 5 && year.people.find((p: any) => p.userId === users.apoC.id).vacation.remaining === 9 && year.periods.some((p: any) => p.name === "Winterferien" && p.to.endsWith("-02-05")), "year overview with vacation and school holidays");
  check(mine.people.length === 1 && mine.people[0].userId === users.apoB.id, "employees only see themselves in the year overview");

  // Kalender-Abo: Entwurf unsichtbar
  const { url } = await a.request("/api/me/calendar", "POST"), feed = new URL(url).pathname, open = new t.Session();
  check(!(await open.request(feed)).includes("VEVENT"), "calendar feed hides drafts");

  // Ausfall
  await admin.request("/api/shifts/" + mon.id + "/replacements", "POST", { mode: "ask", userIds: [users.apoB.id] }, 409);
  await admin.request("/api/schedules/" + plan.id, "PATCH", { isPublic: true });
  const calendar = await open.request(feed);
  check(calendar.split("BEGIN:VEVENT").length === 3 && calendar.includes("Rosen-Apotheke") && !calendar.includes(users.apoB.lastName), "calendar feed contains own published shifts only");
  const entry = await admin.request("/api/absences", "POST", { userId: users.apoA.id, categoryId: sick.id, dateFrom: day(1), dateTo: day(2), status: "APPROVED" }, 201);
  check(entry.affectedShifts === 2, "entering a sick note reports the affected shifts");
  const { outages } = await admin.request("/api/outages");
  check(outages.length === 2 && outages[0].shiftId === mon.id && !JSON.stringify(outages).includes("Krank"), "outages list both shifts without the reason");
  check((await a.request("/api/outages")).outages.length === 0 && (await stranger.request("/api/outages")).outages.every((o: any) => o.shiftId !== mon.id), "outages stay hidden without planning permission");
  await a.request("/api/shifts/" + mon.id + "/replacements", "GET", undefined, 404);
  await stranger.request("/api/shifts/" + mon.id + "/replacements", "GET", undefined, 404);
  const found = await admin.request("/api/shifts/" + mon.id + "/replacements");
  check(found.open && found.candidates.map((p: any) => p.userId).join() === [users.apoC.id, users.apoB.id].join(), "only qualified people, lowest hours account first");

  // Anfragen, erste Zusage gewinnt
  const ask = (id: string, names: string[], expected = 200) => admin.request("/api/shifts/" + id + "/replacements", "POST", { mode: "ask", userIds: names.map((n) => users[n].id) }, expected);
  check((await ask(mon.id, ["apoB", "apoC", "pkaD"])).count === 2, "unqualified people are not asked");
  check((await ask(mon.id, ["apoB"])).count === 0, "nobody is asked twice");
  const offerOf = async (s: typeof admin) => (await s.request("/api/offers")).offers;
  const [ob, oc] = [await offerOf(b), await offerOf(c)];
  check(ob.length === 1 && oc.length === 1 && !(await offerOf(pka)).length, "asked people see the offer");
  await c.request("/api/offers/" + ob[0].id, "PATCH", { accept: true }, 404);
  const race = await Promise.allSettled([b.request("/api/offers/" + ob[0].id, "PATCH", { accept: true }), c.request("/api/offers/" + oc[0].id, "PATCH", { accept: true })]);
  check(race.filter((r) => r.status === "fulfilled").length === 1, "only the first acceptance wins");
  const shift = (await admin.request("/api/schedules?kw=" + week.weekNumber + "&year=" + week.year + "&standort=" + branch.id)).schedule.shifts.find((s: any) => s.id === mon.id);
  check(shift.bookings.length === 1 && shift.bookings[0].userId !== users.apoA.id && !!shift.bookings[0].confirmedAt, "replacement takes the place and is confirmed");
  check(!(await offerOf(b)).length && !(await offerOf(c)).length && (await admin.request("/api/outages")).outages.length === 1, "remaining offers are closed");

  await ask(tue.id, ["apoB"]);
  await b.request("/api/offers/" + (await offerOf(b))[0].id, "PATCH", { accept: false });
  check((await ask(tue.id, ["apoB"])).count === 0, "a refusal is final");
  await admin.request("/api/shifts/" + tue.id + "/replacements", "POST", { mode: "assign", userId: users.pkaD.id }, 409);
  await admin.request("/api/shifts/" + tue.id + "/replacements", "POST", { mode: "assign", userId: users.apoC.id });
  check((await admin.request("/api/outages")).outages.length === 0, "direct assignment replaces the absent person");
  await admin.request("/api/shifts/" + tue.id + "/replacements", "POST", { mode: "assign", userId: users.apoB.id }, 409);
  check((await ask(wed.id, ["apoB"])).count === 1, "asking also works for open places");
  await admin.request("/api/bookings", "POST", { shiftId: wed.id, userId: users.apoB.id });
  check(!(await offerOf(b)).length, "a normal assignment settles the offer");

  // Zustellung
  check(await until(() => mails.some((m) => m.includes(users.apoB.email) && decode(m).includes("Kannst du einspringen?"))), "request to step in is sent by e-mail");
  const text = mails.map(decode).join("\n");
  check(!text.includes("Krank"), "e-mails never contain the reason of an absence");
  await admin.request("/api/messages", "POST", { subject: "Vertraulich", body: "Geheimer Inhalt", recipientIds: [users.pkaD.id] }, 201);
  check(await until(() => mails.some((m) => m.includes(users.pkaD.email) && decode(m).includes("Neue Nachricht"))) && !mails.map(decode).join("").includes("Geheimer Inhalt"), "personal messages are only announced");
  await c.request("/api/me/notifications", "PATCH", { email: false });
  const before = mails.filter((m) => m.includes(users.apoC.email)).length;
  await admin.request("/api/messages", "POST", { subject: "Info", body: "x", recipientIds: [users.apoC.id, users.pkaD.id] }, 201);
  const pkaMails = mails.filter((m) => m.includes(users.pkaD.email)).length;
  await until(() => mails.filter((m) => m.includes(users.pkaD.email)).length > pkaMails);
  check(mails.filter((m) => m.includes(users.apoC.email)).length === before, "e-mail can be switched off");

  // Geraete und Links
  const keys = { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" };
  await a.request("/api/me/notifications", "POST", { endpoint: "https://intern.example.org/x", keys }, 400);
  await a.request("/api/me/notifications", "POST", { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys, label: "Testhandy" });
  const settings = await a.request("/api/me/notifications");
  check(settings.devices.length === 1 && settings.publicKey.length > 80 && !JSON.stringify(settings).includes("privateKey"), "device registered, only known push services accepted");
  await b.request("/api/me/notifications", "DELETE", { id: settings.devices[0].id });
  check((await a.request("/api/me/notifications")).devices.length === 1, "nobody removes devices of others");
  await a.request("/api/me/notifications", "DELETE", { id: settings.devices[0].id });
  const renewed = new URL((await a.request("/api/me/calendar", "POST")).url).pathname;
  await open.request(feed, "GET", undefined, 404);
  await open.request(renewed);
  await a.request("/api/me/calendar", "DELETE");
  await open.request(renewed, "GET", undefined, 404);
  check(true, "calendar links can be renewed and switched off");
  for (const file of ["/sw.js", "/manifest.webmanifest", "/icon-192.png"]) await open.request(file);
}
