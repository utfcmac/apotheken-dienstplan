/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars */
/** Rechenregeln ohne Datenbank: Besetzung, Arbeitszeit, Konten, automatische Planung. */
import { internationalNumber, messageNumber, smsHref, stepInText, swapText, telHref, whatsappHref } from "../src/lib/contacts";
import assert from "node:assert/strict";
import { creditedMinutes, netMinutes, shiftMinutes, shiftRange, isoWeek, weekDays, weekdayOf } from "../src/lib/berlin";
import { formatDateShort } from "../src/lib/utils/calendar";
import { coverageIssues, needs, personIssues, satisfies, type CheckShift, type StaffingRuleInput } from "../src/lib/checks";
import { dailyTarget, plainTarget, vacationDays, type AbsenceSpan, type Contract } from "../src/lib/balance";
import { berlinInstant, calendar, parsePeriods } from "../src/lib/ics";
import { isPushEndpoint, noticeFor } from "../src/lib/delivery";
import { anmeldePfad, linkText, sprungziel, zielNachAnmeldung } from "../src/lib/sprungziele";
import { shortages, type Staffer } from "../src/lib/absence-impact";
import { solvePlan, type PlanInput, type PlanPerson } from "../src/lib/auto-plan";
import { leseWoche, monatVersetzt, monatZurWoche, planPfad, wochenImMonat, wocheText, wocheVersetzt, wocheZumMonat } from "../src/lib/plan-zeitraum";
import { abwesenheitsPfad, ersterMonat, leseAnker, leseAnsicht, spanneVon, titelVon, versetzt } from "../src/lib/abwesenheit-zeitraum";
import { staffingRuleInput, openingHoursInput } from "../src/lib/org-structure";

let n = 0;
const ok = (value: unknown, message: string) => { assert.ok(value, message); n++; console.log("PASS: " + message); };
// KW 2/2027: Montag 11.01. bis Sonntag 17.01.
const WEEK = ["2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14", "2027-01-15", "2027-01-16", "2027-01-17"];
let id = 0;
function shift(date: string, shiftFrom: string, shiftTo: string, userIds: string[], extra: Partial<CheckShift> = {}): CheckShift {
  const w = isoWeek(date), base = { shiftFrom, shiftTo, dayOfWeek: weekdayOf(date), schedule: w };
  return { id: "s" + id++, ...shiftRange(base), kind: "REGULAR", shiftFrom, shiftTo, pauseOption: "PER_SHIFT", pauseValue: 60, creditMinutes: null, userIds, ...extra };
}
const rule: StaffingRuleInput = { id: "r", qualification: "Apotheker", minCount: 1, days: [1, 2, 3, 4, 5, 6, 7], timeFrom: null, timeTo: null };
const quals = new Map([["ina", ["Apotheker"]], ["tom", ["apotheker "]], ["jan", ["PTA"]]]);
const opening = { "1": [["08:30", "18:30"]] as [string, string][], "2": [["08:30", "13:00"], ["14:00", "18:00"]] as [string, string][] };
const person = (userId: string, hours: number | null = null) => ({ userId, name: userId, weeklyMinutes: hours === null ? null : hours * 60 });
const kinds = (list: { kind: string }[]) => list.map((i) => i.kind).sort().join();

export async function ruleTests() {
  // --- Zeiträume der Abwesenheiten ---
  const feb = { month: 2, year: 2028 }, spanne = (stufe: "monat" | "quartal" | "jahr") => Object.values(spanneVon(stufe, feb)).join();
  ok(spanne("monat") === "2028-02-01,2028-02-29" && spanne("quartal") === "2028-01-01,2028-03-31" && spanne("jahr") === "2028-01-01,2028-12-31", "absence views cover whole months, quarters and years");
  ok(spanneVon("quartal", { month: 12, year: 2026 }).bis === "2026-12-31" && ersterMonat("quartal", { month: 12, year: 2026 }).month === 10, "last quarter ends with the year");
  ok(JSON.stringify([versetzt("monat", { month: 12, year: 2026 }, 1), versetzt("quartal", feb, -1), versetzt("jahr", feb, 1)]) === JSON.stringify([{ month: 1, year: 2027 }, { month: 11, year: 2027 }, { month: 2, year: 2029 }]), "absence views step by their own length and keep the month");
  ok(titelVon("monat", feb) === "Februar 2028" && titelVon("quartal", { month: 7, year: 2027 }) === "3. Quartal 2027" && titelVon("jahr", feb) === "2028", "absence views name their period");
  ok(leseAnsicht("woche") === "liste" && leseAnsicht("quartal") === "quartal" && leseAnker("13-2027", "2026-12-25").month === 12 && leseAnker("01-9999", "2026-12-25").year === 2026 && leseAnker(new URL("http://x" + abwesenheitsPfad("monat", feb)).searchParams.get("monat")).year === 2028, "absence view and month survive the address, nonsense falls back to today");

  // --- Telefonnummern ---
  const number = (v: string) => internationalNumber(v);
  ok(["0170 1234567", "+49 170 1234567", "0049 170/1234567", "+49 (0)170 1234567", "+49 0170-1234567", "(0170) 123 45 67"].every((v) => number(v) === "491701234567"), "German mobile numbers become international however they are written");
  ok(number("+43 660 1234567") === "436601234567" && number("123456") === null && number("0170 1234567 (abends)") === null && number("") === null, "foreign numbers keep their country, incomplete ones are not guessed");
  ok(telHref("040 123456") === "tel:+4940123456" && telHref("123456") === "tel:123456" && telHref("Musterweg 12345") === null, "numbers can be called, other entries cannot");
  const reach = (mobile: string | null, phone: string | null) => messageNumber({ firstName: "Mara", mobile, phone });
  ok(reach(null, "040 123456") === null && reach(null, "0151 23456789") === "4915123456789" && reach("0170 1234567", "0151 23456789") === "491701234567", "messages go to mobile numbers only");
  const text = stepInText("Mara", ["Di., 29.12., 08:00–16:30 · Hauptapotheke"], "Ina Beispiel");
  ok(text === "Hallo Mara, kannst du einspringen?\n\nDi., 29.12., 08:00-16:30, Hauptapotheke\n\nBitte gib mir kurz Bescheid. Viele Grüße, Ina Beispiel", "the message names only the shift");
  ok(/schon eingeteilt\. Könnten wir etwas tauschen\?/.test(swapText("Mara", "Di., 29.12.", "Ina Beispiel")) && !swapText("Mara", "Di., 29.12.", "").includes("einspringen"), "people who already work are asked for a swap");
  ok(new URL(whatsappHref("491701234567", text)).searchParams.get("text") === text && whatsappHref("491701234567", "a&b #1").endsWith("/491701234567?text=a%26b%20%231") && smsHref("491701234567", "a&b").endsWith("sms:+491701234567?&body=a%26b"), "message links carry the whole text");

  // --- Kalendertage ---
  ok(weekDays(2027, 2).join() === WEEK.join() && weekDays(2026, 53)[6] === "2027-01-03" && weekDays(2027, 2).map(formatDateShort)[0] === "11.01.", "days of a week are plain dates, independent of the time zone");

  // --- Dauer ---
  const duty = shift(WEEK[0], "08:30", "08:30", ["ina"], { kind: "NIGHT_DUTY", pauseValue: 0 });
  ok(shiftMinutes(duty) === 1440 && duty.end - duty.start === 1440, "night duty with equal times lasts 24 hours");
  ok(creditedMinutes({ ...duty, creditMinutes: 390 }) === 390 && netMinutes(shift(WEEK[0], "08:30", "17:00", [])) === 450, "credited hours override the duration, breaks are deducted");

  // --- Mindestbesetzung ---
  const cover = (shifts: CheckShift[], holidays: string[] = [], r = rule) => coverageIssues(needs(WEEK, opening, [r], new Set(holidays)), shifts, quals);
  ok(cover([]).length === 3, "each opening period without pharmacist is one gap");
  ok(cover([shift(WEEK[0], "08:30", "18:30", ["jan"])]).length === 3, "a PTA does not replace the pharmacist");
  const gap = cover([shift(WEEK[0], "08:30", "13:00", ["ina"]), shift(WEEK[0], "14:00", "18:30", ["tom"]), shift(WEEK[1], "08:00", "18:00", ["ina"])]);
  ok(gap.length === 1 && gap[0].text.includes("13:00–14:00"), "gap between two pharmacists is reported with its exact time");
  ok(cover([shift(WEEK[1], "08:00", "18:30", ["ina"])], [WEEK[0]]).length === 0, "holidays need no staffing");
  ok(cover([duty]).every((i) => i.date !== WEEK[0]), "a pharmacist on night duty covers opening hours");
  ok(cover([shift(WEEK[0], "08:30", "18:30", ["ina", "tom"]), shift(WEEK[1], "08:30", "18:00", ["ina", "ina"])], [], { ...rule, minCount: 2 }).length === 2, "the same person never counts twice");
  ok(satisfies("Apotheker, Pharmazieingenieur", ["pharmazieingenieur"]) && !satisfies("Apotheker", ["PTA"]) && satisfies(null, []), "rules accept equivalent qualifications");

  // --- Arbeitszeit ---
  const long = [shift(WEEK[0], "08:30", "18:30", ["ina"]), shift(WEEK[0], "18:30", "23:59", ["ina"]), shift(WEEK[1], "05:00", "08:30", ["ina"])];
  ok(kinds(personIssues(person("ina"), long, WEEK)) === "day,rest", "long day and short rest are both reported");
  ok(personIssues(person("ina"), [shift(WEEK[0], "08:00", "12:00", ["ina"]), shift(WEEK[0], "15:00", "19:00", ["ina"])], WEEK).length === 0, "split shifts on one day are not a rest violation");
  ok(kinds(personIssues(person("ina"), [shift("2027-01-10", "14:00", "22:00", ["ina"]), shift(WEEK[0], "06:00", "10:00", ["ina"])], WEEK)) === "rest", "rest is checked across the week boundary");
  ok(personIssues(person("ina"), [shift(WEEK[0], "09:00", "20:00", ["ina"]), shift(WEEK[1], "07:00", "11:00", ["ina"])], WEEK).length === 0, "exactly 11 hours of rest are fine");
  ok(kinds(personIssues(person("ina"), [duty, shift(WEEK[1], "08:30", "17:00", ["ina"])], WEEK)) === "rest", "working right after night duty is reported");
  ok(kinds(personIssues(person("jan"), [shift(WEEK[0], "08:00", "15:00", ["jan"], { pauseValue: 0 })], WEEK)) === "break", "missing break is reported");
  const six = WEEK.slice(0, 6).map((d) => shift(d, "08:30", "18:30", ["jan"]));
  ok(kinds(personIssues(person("jan", 30), six, WEEK)) === "contract,week", "54 hours exceed the weekly limit and the contract");
  ok(!personIssues(person("jan"), six, WEEK).some((i) => i.kind === "contract"), "contract hours stay hidden without permission");

  // --- Konten ---
  const contracts: Contract[] = [{ validFrom: "1970-01-01", hoursPerWeek: 40, workDays: [1, 2, 3, 4, 5] }, { validFrom: "2027-01-13", hoursPerWeek: 18, workDays: [3, 4, 5] }];
  ok(plainTarget(contracts, WEEK[1]) === 480 && plainTarget(contracts, WEEK[2]) === 360 && plainTarget(contracts, "2027-01-18") === 0, "new contract applies from its start date only");
  const vacation: AbsenceSpan = { from: "2026-12-30", to: "2027-01-05", usesBalance: false, isVacation: true, approved: true };
  const newYear = new Set(["2027-01-01"]), base = [contracts[0]];
  ok(dailyTarget(base, [], newYear, "2027-01-01") === 0 && dailyTarget(base, [vacation], newYear, "2027-01-04") === 0, "holidays and vacation have no target hours");
  ok(dailyTarget(base, [{ ...vacation, isVacation: false, usesBalance: true }], newYear, "2027-01-04") === 480, "time off in lieu keeps the target and lowers the balance");
  ok(vacationDays(base, [vacation, vacation], newYear, 2027, true) === 2 && vacationDays(base, [vacation], newYear, 2026, true) === 2, "vacation counts working days once, split by year, without holidays");
  const ill: AbsenceSpan = { ...vacation, from: "2027-01-04", to: "2027-01-04", isVacation: false };
  ok(vacationDays(base, [vacation, ill], newYear, 2027, true) === 1 && vacationDays(base, [ill, vacation], newYear, 2026, true) === 2, "days already approved as sick do not use up vacation");
  ok(vacationDays(base, [vacation, { ...ill, approved: false }], newYear, 2027, true) === 2 && vacationDays(base, [{ ...vacation, approved: false }, ill], newYear, 2027, false) === 1, "only approved sick days count, also against requested vacation");
  ok(vacationDays(base, [vacation, { ...ill, usesBalance: true }], newYear, 2027, true) === 2, "time off in lieu does not make vacation free of charge");

  // --- Eingaben ---
  ok(!staffingRuleInput.safeParse({ qualification: null, minCount: 1, days: [1], timeFrom: "08:00" }).success, "rule with only a start time is rejected");
  ok(!openingHoursInput.safeParse({ "1": [["08:00", "13:00"], ["12:00", "18:00"]] }).success && openingHoursInput.safeParse(opening).success, "overlapping opening hours are rejected");

  // --- Automatische Planung ---
  const people: PlanPerson[] = [
    { userId: "ina", qualifications: ["Apotheker"], workDays: [1, 2, 3, 4, 5, 6], weeklyMinutes: 2400, targetMinutes: 2400, recentSaturdays: 3 },
    { userId: "tom", qualifications: ["Apotheker"], workDays: [1, 2, 3, 4, 5, 6], weeklyMinutes: 2400, targetMinutes: 2400, recentSaturdays: 0 },
    { userId: "jan", qualifications: ["PTA"], workDays: [1, 2, 3, 4, 5, 6], weeklyMinutes: 1200, targetMinutes: 1200, recentSaturdays: 0 },
  ];
  const open = (date: string, from: string, to: string, free: number) => ({ ...shift(date, from, to, []), free });
  const run = (o: PlanInput["open"], extra: Partial<PlanInput> = {}) => solvePlan({ open: o, existing: [], people, needs: [], possible: () => true, overtimeMinutes: 0, weekDates: WEEK, ...extra });
  const mon = open(WEEK[0], "08:30", "18:30", 1);
  const covered = await run([mon], { needs: needs([WEEK[0]], opening, [rule], new Set()) });
  ok(covered.length === 1 && covered[0].userId !== "jan", "a single place goes to a pharmacist when the rule needs one");
  const saturday = await run([open(WEEK[5], "09:00", "13:00", 1)], { people: people.slice(0, 2) });
  ok(saturday[0]?.userId === "tom", "Saturdays go to the person with fewer recent Saturdays");
  const week = WEEK.slice(0, 6).map((d) => open(d, "08:30", "18:30", 3));
  const full = await run(week), minutes = (u: string) => full.filter((p) => p.userId === u).length * 540;
  ok(minutes("jan") <= 1200 && minutes("ina") <= 2400 && minutes("tom") <= 2400 && full.length === 10, "contract hours are respected without overtime");
  ok((await run(week, { overtimeMinutes: 600 })).length === 13, "allowed overtime fills more places");
  const late = open(WEEK[0], "14:00", "23:00", 1), early = open(WEEK[1], "06:00", "12:00", 1);
  ok((await run([late, early], { people: [people[0]] })).length === 1, "automatic plan keeps 11 hours of rest");
  ok((await run([early], { people: [people[0]], existing: [shift(WEEK[0], "14:00", "23:00", ["ina"])] })).length === 0, "existing shifts are respected");
  ok((await run([mon], { possible: () => false })).length === 0 && (await run([])).length === 0, "nobody available gives an empty proposal");
  const team: PlanPerson[] = Array.from({ length: 25 }, (_, i) => ({ userId: "p" + i, qualifications: [i < 5 ? "Apotheker" : "PTA"], workDays: [1, 2, 3, 4, 5, 6], weeklyMinutes: 1800, targetMinutes: 1800, recentSaturdays: i % 4 }));
  const big = WEEK.slice(0, 6).flatMap((d) => ["08:00", "09:00", "10:00"].flatMap((f) => [open(d, f, String(Number(f.slice(0, 2)) + 5).padStart(2, "0") + ":00", 3), open(d, "13:00", "19:00", 2)]));
  const started = Date.now(), large = await run(big, { people: team, needs: needs(WEEK, Object.fromEntries(["1", "2", "3", "4", "5", "6"].map((d) => [d, [["08:00", "19:00"]]])), [rule], new Set()) });
  ok(large.length > 60 && Date.now() - started < 20000, `large week with 25 people solved (${large.length} places, ${Date.now() - started} ms)`);

  // Kalender und Benachrichtigungen
  const at = (d: string, h: number) => berlinInstant(Date.parse(d) / 60000 + h * 60).toISOString();
  ok(at("2027-01-11", 8) === "2027-01-11T07:00:00.000Z" && at("2027-07-01", 8) === "2027-07-01T06:00:00.000Z" && at("2027-03-28", 8) === "2027-03-28T06:00:00.000Z", "calendar times respect daylight saving time");
  const feed = calendar("Test", [{ id: "1", start: 0, end: 60, title: "Früh, Spät; " + "ä".repeat(60), location: null }]);
  ok(feed.split("\r\n").every((l) => Buffer.byteLength(l) <= 75) && feed.replace(/\r\n /g, "").includes("SUMMARY:Früh\\, Spät\\; " + "ä".repeat(60)), "calendar lines are folded and escaped");
  ok(JSON.stringify(parsePeriods("BEGIN:VEVENT\nDTSTART;VALUE=DATE:20270201\nDTEND;VALUE=DATE:20270206\nSUMMARY:Ferien\nEND:VEVENT\nBEGIN:VEVENT\nSUMMARY:kaputt\nEND:VEVENT")) === '[{"name":"Ferien","dateFrom":"2027-02-01","dateTo":"2027-02-05"}]', "whole-day end is exclusive, broken entries are skipped");
  ok(isPushEndpoint("https://web.push.apple.com/abc") && isPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/x") && !["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.org/x", "https://127.0.0.1/x", "https://fcm.googleapis.com:8443/x", "x"].some(isPushEndpoint), "only known push services are contacted");
  const personal = noticeFor({ id: "m1", subject: "Geheim", teaser: null, link: null });
  ok(!JSON.stringify(personal).includes("Geheim") && personal.link === "/portal/inbox?id=m1", "personal messages are announced without content and open directly");

  // Links in E-Mails und Benachrichtigungen
  const leave = (status: string) => sprungziel.abwesenheit({ id: "x", dateFrom: new Date("2027-02-01"), status });
  ok(leave("PENDING") === "/employees/absences?ansicht=monat&monat=02-2027#abwesenheit-x" && leave("DECLINED").includes("ansicht=liste"), "leave opens the calendar of its month, declined leave the list");
  ok(sprungziel.planung({ id: "s", schedule: { weekNumber: 2, year: 2027, branchId: "b" } }) === "/schedule/flexible/02-2027?standort=b#schicht-s" && sprungziel.woche({ weekNumber: 2, year: 2027 }, "2027-01-11") === "/schedule/employee/02-2027#tag-2027-01-11", "plan links name week, branch and shift");
  const goal = leave("PENDING").split("#")[0], after = (ziel: string) => zielNachAnmeldung("?ziel=" + encodeURIComponent(ziel), "");
  ok(zielNachAnmeldung(new URL(anmeldePfad(goal), "http://x").search, "#abwesenheit-x") === leave("PENDING") && zielNachAnmeldung("", "#antrag-1") === "/dashboard#antrag-1" && anmeldePfad("/dashboard") === "/login", "login leads back to the linked place");
  ok(linkText(leave("PENDING")) === "In den Abwesenheiten ansehen" && linkText("/dashboard") === "Startseite öffnen" && linkText("/portal/inbox") === null && linkText(null) === null, "messages offer a button only when there is somewhere to go");
  ok(["https://evil.example/x", "//evil.example", "/\\evil.example", "/\t/evil.example", "/.//evil.example", "javascript:alert(1)", "/login?ziel=/x", "/api/me", "evil"].every((z) => after(z) === "/dashboard"), "login never leads to another website");

  // Urlaubspruefung
  const mk = (userId: string, days = [1, 2, 3, 4, 5]): Staffer => ({ userId, qualifications: ["Apotheker"], works: (d) => days.includes(weekdayOf(d)) });
  const market = { opening: Object.fromEntries(["1", "2", "3", "4", "5"].map((d) => [d, [["08:00", "18:00"]]])) as any, rules: [rule] };
  const left = (staff: Staffer[], branches = [market], away = (_u: string, _d: string) => false, free = new Set<string>()) => shortages(WEEK, "a", staff, away, branches, free);
  ok(left([mk("a")]).length === 1 && left([mk("a")])[0].left === 0 && left([mk("a")])[0].days === 5, "last pharmacist: the whole week is one shortage");
  ok(left([mk("a"), mk("b"), mk("c")]).length === 0 && left([mk("a"), mk("b")])[0].left === 1, "enough people: no warning, exactly enough: hint");
  ok(left([mk("a"), mk("b"), mk("c")], [market, market])[0].need === 2, "requirements of several locations add up");
  ok(left([mk("a"), mk("b", [1, 2])]).some((s) => s.left === 0 && s.from === "2027-01-13" && s.days === 3), "part-time days of others are considered");
  ok(left([mk("a")], [market], undefined, new Set(WEEK)).length === 0 && left([mk("a", [1])])[0].days === 1, "holidays and own days off are ignored");

  // --- Wechsel zwischen Wochen- und Monatsansicht ---
  const w = (text: string) => leseWoche(text)!, today = "2026-12-25";
  ok(leseWoche("53-2026") !== null && !leseWoche("53-2025") && !leseWoche("0-2026") && !leseWoche("abc"), "only existing calendar weeks are accepted");
  ok(wocheText(wocheVersetzt(w("53-2026"), 1)) === "01-2027" && wocheText(wocheVersetzt(w("01-2027"), -1)) === "53-2026", "paging weeks crosses the year");
  ok(monatVersetzt({ month: 12, year: 2026 }, 1).year === 2027 && monatVersetzt({ month: 1, year: 2027 }, -1).month === 12, "paging months crosses the year");
  ok(monatZurWoche(w("49-2026"), today).month === 12 && monatZurWoche(w("53-2026"), "2027-01-02").month === 1, "a week belongs to one month, the current week to the month of today");
  ok(wocheText(wocheZumMonat({ month: 11, year: 2026 }, w("49-2026"), today)) === "49-2026" && wocheText(wocheZumMonat({ month: 12, year: 2026 }, null, today)) === "52-2026", "month to week: last viewed week, otherwise the current one");
  ok(Array.from({ length: 60 }, (_, i) => monatVersetzt({ month: 1, year: 2025 }, i)).every((m) => JSON.stringify(monatZurWoche(wocheZumMonat(m, null, today), today)) === JSON.stringify(m)), "month to week and back leads to the same month");
  ok(wochenImMonat({ month: 1, year: 2027 }).map(wocheText).join() === "53-2026,01-2027,02-2027,03-2027,04-2027", "calendar lists every week touching the month");
  ok(planPfad("month", "12-2026", { standort: "a b", woche: w("49-2026") }) === "/schedule/month/12-2026?standort=a+b&woche=49-2026" && planPfad("employee", "49-2026", { woche: w("49-2026") }) === "/schedule/employee/49-2026", "view addresses keep location and week");
  console.log("RULES: " + n + " checks passed.");
}
