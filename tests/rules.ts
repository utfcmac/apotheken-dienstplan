/** Rechenregeln ohne Datenbank: Besetzung, Arbeitszeit, Konten, automatische Planung. */
import assert from "node:assert/strict";
import { creditedMinutes, netMinutes, shiftMinutes, shiftRange, isoWeek, weekdayOf } from "../src/lib/berlin";
import { coverageIssues, needs, personIssues, satisfies, type CheckShift, type StaffingRuleInput } from "../src/lib/checks";
import { dailyTarget, plainTarget, vacationDays, type AbsenceSpan, type Contract } from "../src/lib/balance";
import { solvePlan, type PlanInput, type PlanPerson } from "../src/lib/auto-plan";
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
  console.log("RULES: " + n + " checks passed.");
}
