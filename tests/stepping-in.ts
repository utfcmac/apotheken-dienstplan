/* eslint-disable @typescript-eslint/no-explicit-any */
/** Einspringen ausserhalb der eingetragenen Verfuegbarkeit - in der zweiten Organisation, nach tests/replacement.ts. */
import { addDate, berlinDate, isoWeek, weekDate } from "../src/lib/berlin";
import type { TestContext } from "./permissions";
import { decode, mails } from "./replacement";

export async function steppingInTests(t: TestContext) {
  const { check, users } = t;
  const login = async (name: string) => { const s = new t.Session(); await s.login(users[name].email); return s; };
  const admin = await login("foreign"), b = await login("apoB"), c = await login("apoC");
  const week = isoWeek(addDate(berlinDate(), 42)), next = isoWeek(addDate(berlinDate(), 49)), monday = weekDate(week.year, week.weekNumber), day = (n: number) => addDate(monday, n - 1);
  const branch = (await admin.request("/api/branches", "POST", { name: "Tulpen-Apotheke" })).branch;
  const planPath = "/api/schedules?kw=" + week.weekNumber + "&year=" + week.year + "&standort=" + branch.id;
  const plan = (await admin.request(planPath)).schedule;
  const make = async (dayOfWeek: number, more = {}) => (await admin.request("/api/shifts", "POST", { scheduleId: plan.id, dayOfWeek, shiftFrom: "08:00", shiftTo: "16:00", maxEmployees: 1, pauseValue: 30, requiredQualifications: ["Apotheker"], ...more })).shifts[0];
  const window = (s: typeof admin, n: number, timeFrom: string, timeTo: string, available: boolean) => s.request("/api/availability", "POST", { date: day(n), timeFrom, timeTo, available, note: "Privater Hinweis" });
  const booked = async (id: string) => (await admin.request(planPath)).schedule.shifts.find((s: any) => s.id === id).bookings;
  const search = (id: string) => admin.request("/api/shifts/" + id + "/replacements");
  const post = (id: string, mode: string, name: string, expected = 200) => admin.request("/api/shifts/" + id + "/replacements", "POST", mode === "ask" ? { mode, userIds: [users[name].id] } : { mode, userId: users[name].id }, expected);
  const names = (list: any[]) => list.map((p) => p.name).join();

  // Montag: Bodo nicht verfuegbar, Clara nur vormittags, Aylin krank
  const mon = await make(1), tue = await make(2), wed = await make(3), thu = await make(4);
  const categories = (await admin.request("/api/absences/categories")).categories, sick = categories.find((x: any) => x.name === "Krankheit");
  const absence = (await admin.request("/api/absences", "POST", { userId: users.apoA.id, categoryId: sick.id, dateFrom: day(1), dateTo: day(1), status: "APPROVED" }, 201)).absence;
  await window(b, 1, "07:00", "20:00", false);
  await window(c, 1, "08:00", "12:00", true);
  const found = await search(mon.id);
  check(!found.candidates.length && ["Bodo Tulpe,Clara Nelke", "Clara Nelke,Bodo Tulpe"].includes(names(found.away)), "unavailable people are listed separately");
  const reason = (name: string) => found.away.find((p: any) => p.userId === users[name].id).away;
  check(reason("apoB") === "nicht verfügbar (07:00–20:00)" && reason("apoC") === "nur 08:00–12:00 verfügbar" && !JSON.stringify(found).includes("Privater Hinweis"), "the list tells why, without private notes");
  const no = (name: string) => found.blocked.find((p: any) => p.userId === users[name].id)?.reason;
  check(no("apoA") === "abwesend (Krankheit)" && no("pkaD") === "Qualifikation fehlt: Apotheker", "blocked people are shown with the reason");
  // Kontakt unter "Nicht moeglich": nur wer fachlich passt und bloss zur selben Zeit arbeitet
  for (const name of ["apoA", "apoB", "pkaD"]) await admin.request("/api/employees/" + users[name].memberId, "PATCH", { mobile: "0170 1000001" });
  const clash = await make(5), other = await make(5, { requiredQualifications: [] });
  await admin.request("/api/bookings", "POST", { shiftId: other.id, userId: users.apoB.id });
  const contactOf = (list: any[], name: string) => list.find((p: any) => p.userId === users[name].id)?.contact;
  const clashing = (await search(clash.id)).blocked;
  check(clashing[0].userId === users.apoB.id && clashing[0].reason === "hat zur selben Zeit eine andere Schicht" && clashing[0].contact.mobile === "0170 1000001", "someone who only works at the same time can be contacted");
  check(contactOf(clashing, "pkaD") === null && contactOf(found.blocked, "apoA") === null && contactOf((await search(mon.id)).blocked, "apoA") === null, "absent or unqualified people are not offered for contact");
  for (const s of [clash, other]) await admin.request("/api/shifts/" + s.id, "DELETE");
  const picker = (await admin.request("/api/shifts/" + mon.id + "/candidates")).members;
  check(picker.length === 2 && picker.every((m: any) => m.away), "the picker marks them, too");

  // Automatische Planung, normale Einteilung
  check(!(await admin.request("/api/schedules/" + plan.id + "/auto-plan", "POST", {})).proposals.some((p: any) => p.shiftId === mon.id), "automatic plan leaves unavailable people out");
  const auto = await admin.request("/api/schedules/" + plan.id + "/auto-plan", "PUT", { assignments: [{ shiftId: mon.id, userId: users.apoB.id }] });
  check(auto.assigned === 0 && auto.failed.length === 1, "automatic plan cannot assign them either");
  await post(mon.id, "assign", "apoB", 409);
  await admin.request("/api/bookings", "POST", { shiftId: mon.id, userId: users.apoB.id }, 409);
  for (const name of ["apoA", "pkaD"]) { await post(mon.id, "agreed", name, 409); await admin.request("/api/bookings", "POST", { shiftId: mon.id, userId: users[name].id, agreed: true }, 409); }
  check(!(await booked(mon.id)).length, "sickness and missing qualification stay blocked even with consent");
  await b.request("/api/bookings", "POST", { shiftId: mon.id, userId: users.apoB.id, agreed: true }, 404);
  await b.request("/api/shifts/" + mon.id + "/replacements", "POST", { mode: "agreed", userId: users.apoB.id }, 404);

  // Fragen und selbst zusagen
  await admin.request("/api/schedules/" + plan.id, "PATCH", { isPublic: true });
  check((await post(mon.id, "ask", "apoB")).count === 1 && (await post(mon.id, "ask", "apoA")).count === 0, "unavailable people can be asked, sick people cannot");
  const offer = (await b.request("/api/offers")).offers[0];
  check(offer.hint === "Deine Angabe für diesen Tag: nicht verfügbar (07:00–20:00)." && (await b.request("/api/app/start")).offers[0].hint === offer.hint, "the request reminds of the own entry");
  const ill = (await admin.request("/api/absences", "POST", { userId: users.apoB.id, categoryId: sick.id, dateFrom: day(1), dateTo: day(1), status: "APPROVED" }, 201)).absence;
  check(!(await b.request("/api/offers")).offers.length, "a request disappears once the person is absent");
  check((await b.request("/api/offers/" + offer.id, "PATCH", { accept: true }, 409)).error === "Du bist an diesem Tag als abwesend eingetragen.", "a late acceptance is refused in plain words");
  await admin.request("/api/absences/" + ill.id, "DELETE");
  await b.request("/api/offers/" + offer.id, "PATCH", { accept: true });
  const [own] = await booked(mon.id);
  check(own.userId === users.apoB.id && own.stepsIn && !!own.confirmedAt, "their acceptance assigns them as stepping in");
  await admin.request("/api/shifts/" + mon.id, "PATCH", { title: "Kasse", shiftTo: "15:00" });
  check(/Zusage galt nur/.test((await admin.request("/api/shifts/" + mon.id, "PATCH", { shiftTo: "18:00" }, 409)).error), "the consent covers only the agreed time");

  // Zusage am Telefon, auch nach einer Absage
  await window(c, 2, "00:00", "23:59", false);
  await post(tue.id, "ask", "apoC");
  await c.request("/api/offers/" + (await c.request("/api/offers")).offers[0].id, "PATCH", { accept: false });
  await post(tue.id, "agreed", "apoC");
  const [phone] = await booked(tue.id);
  check(phone.userId === users.apoC.id && phone.stepsIn && !phone.confirmedAt, "consent by phone assigns at once and waits for the confirmation");
  const news = (await c.request("/api/messages")).messages.filter((m: any) => m.subject === "Du springst ein");
  check(news.length === 1 && news[0].body.includes("Extern Test hat deine Zusage eingetragen"), "the person is told who entered the consent");
  const log = (await admin.request("/api/audit")).entries.filter((e: any) => e.action.startsWith("Zusage zum Einspringen"));
  check(log.length === 1 && log[0].actor === "Extern Test" && log[0].subject === "Clara Nelke", "the log keeps who entered it");
  check(!mails.map(decode).join("\n").includes("Privater Hinweis"), "no reason in e-mails");

  // Mittwoch: normal frei; ohne Hindernis bleibt es eine normale Einteilung
  await post(wed.id, "ask", "apoB");
  check((await b.request("/api/offers")).offers[0].hint === null, "no reminder without an own entry");
  await post(wed.id, "agreed", "apoB");
  check(!(await booked(wed.id))[0].stepsIn, "people who are available are assigned as usual");

  // Mehrere Schichten auf einmal: nur auf ausdruecklichen Wunsch
  await window(b, 4, "00:00", "23:59", false);
  const askAll = (away?: boolean) => admin.request("/api/replacements", "POST", { shiftIds: [thu.id], userIds: [users.apoB.id], away });
  const fit = (await admin.request("/api/replacements?schichten=" + thu.id)).people.find((p: any) => p.userId === users.apoB.id).shifts[0];
  check(fit.away === "nicht verfügbar (ganztags)" && (await askAll()).people === 0 && (await askAll(true)).people === 1, "the search for several shifts asks them only on request");

  // Woche kopieren: die Zusage gilt nicht fuer die naechste Woche
  await b.request("/api/availability", "POST", { date: addDate(day(1), 7), timeFrom: "00:00", timeTo: "23:59", available: false });
  await admin.request("/api/schedules/" + plan.id + "/copy-week", "POST", { weeks: 1 });
  const copy = (await admin.request("/api/schedules?kw=" + next.weekNumber + "&year=" + next.year + "&standort=" + branch.id)).schedule.shifts;
  const copied = (n: number) => copy.find((s: any) => s.dayOfWeek === n).bookings;
  check(!copied(1).length && copied(2).length === 1 && !copied(2)[0].stepsIn, "copying a week does not copy the consent");

  // Aufraeumen
  for (const s of [mon, tue, wed, thu, ...copy]) await admin.request("/api/shifts/" + s.id, "DELETE");
  await admin.request("/api/absences/" + absence.id, "DELETE");
}
