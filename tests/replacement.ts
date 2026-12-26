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
export const decode = (mail: string) => Buffer.from(mail.replace(/=\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), "latin1").toString("utf8");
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

  // Urlaub auf einem Kranktag und umgekehrt
  const ill = (await admin.request("/api/absences", "POST", { userId: users.apoA.id, categoryId: sick.id, dateFrom: day(4), dateTo: day(4), status: "APPROVED" }, 201)).absence;
  const overIll = await impact(a, "apoA", day(3), day(5), 200, "&categoryId=" + holiday.id);
  check(overIll.vacation[0].days === 2 && overIll.overlaps.length === 1 && overIll.overlaps[0].from === day(4) && !overIll.overlaps[0].pending && overIll.overlaps[0].note === "Zählt nicht als Urlaub.", "vacation over a sick day names it and does not charge it");
  const trip = (await admin.request("/api/absences", "POST", { userId: users.apoA.id, categoryId: holiday.id, dateFrom: day(3), dateTo: day(5), status: "APPROVED" }, 201)).absence;
  const taken = async () => (await a.request("/api/employees/" + users.apoA.memberId + "/account?year=" + day(3).slice(0, 4))).vacation.taken;
  const during = await taken(), again = await impact(admin, "apoA", day(3), day(5), 200, `&categoryId=${holiday.id}&excludeId=${trip.id}`);
  check(again.vacation[0].days === 2 && again.overlaps.length === 1, "an entry does not overlap with itself");
  check((await impact(admin, "apoA", day(5), day(5), 200, "&categoryId=" + sick.id)).overlaps[0].note === "Zählt dann nicht mehr als Urlaub.", "sick leave during vacation says that the day is given back");
  await admin.request("/api/absences/" + ill.id, "DELETE");
  check(during === 2 && await taken() === 3, "vacation account follows sick days");
  await admin.request("/api/absences/" + trip.id, "DELETE");

  // Ferien-Import und Jahresuebersicht
  const ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Winterferien\r\nDTSTART;VALUE=DATE:" + monday.slice(0, 4) + "0201\r\nDTEND;VALUE=DATE:" + monday.slice(0, 4) + "0206\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
  check((await admin.request("/api/periods", "POST", { ics })).created === 1 && (await admin.request("/api/periods", "POST", { ics })).created === 0, "school holidays import once");
  await a.request("/api/periods", "POST", { kind: "BLOCKED", name: "x", from: day(1), to: day(1) }, 403);
  const year = await admin.request("/api/absences/overview?year=" + day(3).slice(0, 4)), mine = await b.request("/api/absences/overview?year=" + day(3).slice(0, 4));
  check(year.people.length === 5 && year.people.find((p: any) => p.userId === users.apoC.id).vacation.remaining === 9 && year.schulferien.ferien.some((p: any) => p.name === "Winterferien" && p.to.endsWith("-02-05")), "year overview with vacation and school holidays");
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

  await longAbsence();

  // Zustellung
  check(await until(() => mails.some((m) => m.includes(users.apoB.email) && decode(m).includes("Kannst du einspringen?"))), "request to step in is sent by e-mail");
  const text = mails.map(decode).join("\n");
  check(text.includes("/dashboard#schicht-" + wed.id) && text.includes("/schedule/flexible/") && text.includes("#abwesenheit-"), "e-mails link to the shift, the plan and the leave they are about");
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
  /** Laengerer Ausfall: alle Schichten in einem Schritt suchen und anfragen. */
  async function longAbsence() {
    const weekAt = (days: number) => { const w = isoWeek(addDate(berlinDate(), days)); return { ...w, monday: weekDate(w.year, w.weekNumber) }; };
    const planAt = async (w: { year: number; weekNumber: number }) => (await admin.request("/api/schedules?kw=" + w.weekNumber + "&year=" + w.year + "&standort=" + branch.id)).schedule;
    const [near, draft, late] = [weekAt(21), weekAt(28), weekAt(35)], plans = [await planAt(near), await planAt(draft), await planAt(late)];
    const create = async (scheduleId: string, dayOfWeek: number, more = {}) => (await admin.request("/api/shifts", "POST", { scheduleId, dayOfWeek, shiftFrom: "08:00", shiftTo: "16:00", maxEmployees: 1, pauseValue: 30, requiredQualifications: ["Apotheker"], ...more })).shifts[0];
    const shifts = [await create(plans[0].id, 2), await create(plans[0].id, 4), await create(plans[1].id, 2), await create(plans[2].id, 2)], ids = shifts.map((s: any) => s.id);
    for (const id of ids) await admin.request("/api/bookings", "POST", { shiftId: id, userId: users.apoA.id });
    const auto = await create(plans[1].id, 3, { maxEmployees: 2 });
    await admin.request("/api/bookings", "POST", { shiftId: auto.id, userId: users.apoA.id });
    const busy = await create(plans[0].id, 4);
    await admin.request("/api/bookings", "POST", { shiftId: busy.id, userId: users.apoB.id });
    for (const p of [plans[0], plans[2]]) await admin.request("/api/schedules/" + p.id, "PATCH", { isPublic: true });
    const away = (await admin.request("/api/absences", "POST", { userId: users.apoA.id, categoryId: sick.id, dateFrom: near.monday, dateTo: addDate(late.monday, 4), status: "APPROVED" }, 201)).absence;
    const out = (await admin.request("/api/outages")).outages;
    check(out.length === 5 && out.every((o: any) => o.absentIds.join() === users.apoA.id) && out[4].shiftId === ids[3], "a long absence lists its later shifts beyond four weeks, too");

    const path = "/api/replacements?schichten=" + ids.join();
    await a.request(path, "GET", undefined, 404);
    await stranger.request(path, "GET", undefined, 404);
    await admin.request("/api/replacements?schichten=", "GET", undefined, 400);
    const all = await admin.request(path);
    check(all.shifts.length === 4 && all.shifts.filter((s: any) => !s.isPublic).length === 1 && all.people.map((p: any) => p.name + p.shifts.length).join() === "Clara Nelke4,Bodo Tulpe3", "one search shows who can take which of the shifts");
    check(!JSON.stringify(all).includes("Krank"), "the search never tells the reason of the absence");
    const hoursB = async () => (await admin.request("/api/shifts/" + ids[0] + "/replacements")).candidates.find((p: any) => p.userId === users.apoB.id).plannedMinutes;
    check(await hoursB() === 450, "candidates show their planned hours of the week");
    const offB = (await admin.request("/api/absences", "POST", { userId: users.apoB.id, categoryId: sick.id, dateFrom: addDate(near.monday, 3), dateTo: addDate(near.monday, 3), status: "APPROVED" }, 201)).absence;
    check(await hoursB() === 0, "hours of candidates leave out shifts they are absent for");
    await admin.request("/api/absences/" + offB.id, "DELETE");

    // Nachtdienst vor dem ersten Abwesenheitstag: braucht Ersatz, die Stunden zaehlen aber.
    const night = await create(plans[0].id, 4, { shiftFrom: "20:00", shiftTo: "08:00", kind: "NIGHT_DUTY", requiredQualifications: [] }), thursday = addDate(near.monday, 3);
    await admin.request("/api/bookings", "POST", { shiftId: night.id, userId: users.pkaD.id });
    const nightState = async () => {
      const booking = (await planAt(near)).shifts.find((s: any) => s.id === night.id).bookings[0];
      const row = (await admin.request("/api/reporting?month=" + Number(thursday.slice(5, 7)) + "&year=" + thursday.slice(0, 4))).employees.find((e: any) => e.userId === users.pkaD.id);
      return [booking.unavailable, booking.hoursCount, row.plannedMinutes].join();
    };
    const offFrom = async (from: string) => (await admin.request("/api/absences", "POST", { userId: users.pkaD.id, categoryId: sick.id, dateFrom: from, dateTo: addDate(near.monday, 4), status: "APPROVED" }, 201)).absence.id;
    check(await nightState() === "false,true,690", "night duty is planned");
    const nextDay = await offFrom(addDate(thursday, 1));
    check(await nightState() === "true,true,690" && (await admin.request("/api/outages")).outages.some((o: any) => o.shiftId === night.id), "absent from the next day: replacement needed, hours still count");
    await admin.request("/api/absences/" + nextDay, "DELETE");
    const sameDay = await offFrom(thursday);
    check(await nightState() === "true,false,0", "absent on the day the duty begins: hours do not count");
    await admin.request("/api/absences/" + sameDay, "DELETE");
    await admin.request("/api/shifts/" + night.id, "DELETE");
    const askAll = (s: typeof admin, shiftIds: string[], names: string[], expected = 200) => s.request("/api/replacements", "POST", { shiftIds, userIds: names.map((n) => users[n].id) }, expected);
    await askAll(stranger, ids, ["apoB"], 404);
    await askAll(admin, [ids[2]], ["apoB"], 409);
    const sent = await askAll(admin, ids, ["apoB", "apoC", "pkaD"]);
    check(sent.people === 2 && sent.shifts === 3, "asks everybody for all published shifts they can take");
    check((await askAll(admin, ids, ["apoB", "apoC"])).people === 0, "asking again sends nothing");
    check((await offerOf(c)).length === 3 && (await offerOf(b)).length === 2 && !(await offerOf(pka)).length, "each shift can be answered on its own");
    const inbox = (await c.request("/api/messages")).messages.filter((m: any) => m.subject === "Kannst du einspringen?" && /Es geht um 3 Schichten/.test(m.body));
    check(inbox.length === 1 && inbox[0].body.split("Rosen-Apotheke").length === 4, "one message for all shifts");
    await b.request("/api/offers/" + (await offerOf(b))[0].id, "PATCH", { accept: true });
    check((await offerOf(c)).length === 2 && (await admin.request(path)).shifts.filter((s: any) => s.open).length === 3, "a taken shift is no longer open");

    // Automatische Planung: Wer ausfaellt, macht seinen Platz frei - ausser in vergangenen Schichten.
    const autoPath = "/api/schedules/" + plans[1].id + "/auto-plan";
    const bookedIn = async (w: ReturnType<typeof weekAt>, id: string) => (await planAt(w)).shifts.find((s: any) => s.id === id).bookings.map((x: any) => x.userId);
    const proposed = await admin.request(autoPath, "POST", {});
    const forAuto = proposed.proposals.filter((p: any) => p.shiftId === auto.id);
    check(proposed.openSlots === 3 && forAuto.length === 2 && forAuto.map((p: any) => p.insteadOf).join() === "," + out[0].absent[0], "automatic plan fills empty places and those of absent people");
    const refused = await admin.request(autoPath, "PUT", { assignments: [{ shiftId: ids[2], userId: users.pkaD.id }] });
    check(refused.assigned === 0 && refused.failed.length === 1 && (await bookedIn(draft, ids[2])).join() === users.apoA.id, "a refused assignment keeps the old booking");
    check((await admin.request(autoPath, "PUT", { assignments: forAuto.map((p: any) => ({ shiftId: p.shiftId, userId: p.userId })) })).assigned === 2 && !(await bookedIn(draft, auto.id)).includes(users.apoA.id), "the absent person is replaced");
    const past = weekAt(-7), pastPlan = await planAt(past), over = await create(pastPlan.id, 2);
    await admin.request("/api/bookings", "POST", { shiftId: over.id, userId: users.apoA.id });
    const pastAway = (await admin.request("/api/absences", "POST", { userId: users.apoA.id, categoryId: sick.id, dateFrom: past.monday, dateTo: addDate(past.monday, 4), status: "APPROVED" }, 201)).absence;
    check((await admin.request("/api/schedules/" + pastPlan.id + "/auto-plan", "POST", {})).openSlots === 0, "past shifts are not filled again");
    await admin.request("/api/absences/" + pastAway.id, "DELETE");
    for (const id of [auto.id, over.id]) await admin.request("/api/shifts/" + id, "DELETE");

    // Platz entfernen
    const wide = await create(plans[2].id, 3, { maxEmployees: 2 });
    await admin.request("/api/bookings", "POST", { shiftId: wide.id, userId: users.apoC.id });
    check((await ask(wide.id, ["apoB"])).count === 1, "second place can be offered");
    const before = (await offerOf(b)).length;
    await a.request("/api/shifts/" + wide.id + "/places", "DELETE", undefined, 404);
    check((await admin.request("/api/shifts/" + wide.id + "/places", "DELETE")).shift.maxEmployees === 1 && (await offerOf(b)).length === before - 1, "removing the last free place settles open requests");
    await admin.request("/api/shifts/" + wide.id + "/places", "DELETE", undefined, 400);

    // Tauschen: jede eigene Schicht, solange sie nicht begonnen hat
    const now = weekAt(0), current = await planAt(now), weekday = (new Date(berlinDate()).getUTCDay() + 6) % 7 + 1;
    const running = await create(current.id, weekday, { shiftFrom: "00:00", shiftTo: "23:59", requiredQualifications: [] });
    await admin.request("/api/bookings", "POST", { shiftId: running.id, userId: users.pkaD.id });
    await admin.request("/api/schedules/" + current.id, "PATCH", { isPublic: true });
    await pka.request("/api/mod-requests", "POST", { shiftId: running.id, kind: "SWAP" }, 409);
    const ownOf = async (id: string) => (await c.request("/api/dashboard")).own.find((s: any) => s.id === id);
    check((await pka.request("/api/dashboard")).own.find((s: any) => s.id === running.id).canSwap === false, "a running shift cannot be swapped");
    check((await c.request("/api/dashboard")).own[0].id !== wide.id && (await ownOf(wide.id)).canSwap, "later shifts can be swapped, too");
    const unseen = await c.request("/api/mod-requests", "POST", { shiftId: wide.id, kind: "SWAP" });
    check(unseen.informed === 0, "says so when nobody can see a swap offer");
    await c.request("/api/mod-requests/" + unseen.request.id, "DELETE");
    const access = (name: string, rights: string[]) => admin.request("/api/employees/" + users[name].memberId + "/access", "PUT", { kind: "branch", branchId: branch.id, rights });
    for (const name of ["apoB", "pkaD"]) await access(name, ["REQUEST_SHIFTS"]);
    const { request: swap, informed } = await c.request("/api/mod-requests", "POST", { shiftId: wide.id, kind: "SWAP", note: "Privater Grund" });
    const news = async (s: typeof admin) => (await s.request("/api/messages")).messages.filter((m: any) => m.subject === "Schicht zu übernehmen");
    const told = await news(b);
    check(informed === 1 && told.length === 1 && !(await news(pka)).length && !(await news(c)).length, "everybody who can take a swap is told, nobody else");
    check(!/Privater Grund|Clara|Nelke/.test(told[0].body), "the message names neither the person nor the reason");
    const offered = await ownOf(wide.id);
    check(offered.swap.id === swap.id && !offered.swap.taken && !offered.canSwap, "the own plan shows the open swap offer");
    await c.request("/api/mod-requests/" + swap.id, "DELETE");
    check((await ownOf(wide.id)).swap === null, "a swap offer can be withdrawn");
    const gone = async (s: typeof admin) => (await s.request("/api/messages")).messages.filter((m: any) => m.subject === "Tauschangebot zurückgezogen");
    check((await gone(b)).length === 1 && !(await gone(pka)).length && !(await gone(c)).length && !/Clara|Nelke/.test((await gone(b))[0].body), "those who were asked learn that the offer is gone");
    const late2 = (await c.request("/api/mod-requests", "POST", { shiftId: wide.id, kind: "SWAP" })).request;
    await admin.request("/api/mod-requests/" + late2.id, "PATCH", { state: "DECLINED" });
    check(/schon entschieden/.test((await c.request("/api/mod-requests/" + late2.id, "DELETE", undefined, 409)).error), "a decided offer says that it is decided");
    for (const name of ["apoB", "pkaD"]) await access(name, []);

    // Aufraeumen fuer die folgenden Tests
    for (const id of [...ids, busy.id, wide.id, running.id]) await admin.request("/api/shifts/" + id, "DELETE");
    await admin.request("/api/absences/" + away.id, "DELETE");
  }
  for (const file of ["/sw.js", "/manifest.webmanifest", "/icon-192.png"]) await open.request(file);
}
