/* eslint-disable @typescript-eslint/no-explicit-any */
/** Personen vor Ort: Kurve, Luecken und Kurztext - gerechnet und ueber die Schnittstelle. */
import assert from "node:assert/strict";
import { addDate, berlinDate, isoWeek, shiftRange, weekDate, weekdayOf } from "../src/lib/berlin";
import { gemeinsameAchse, hoechstwert, tagesBesetzung } from "../src/lib/besetzung";
import { coverageIssues, needs, type CheckShift, type OpeningHours, type StaffingRuleInput } from "../src/lib/checks";
import { planStunden } from "../src/lib/plan-stunden";
import type { TestContext } from "./permissions";

export function staffingRuleTests() {
  let n = 0;
  const ok = (value: unknown, message: string) => { assert.ok(value, message); n++; console.log("PASS: " + message); };
  const MON = "2027-01-11", SUN = "2027-01-17";
  const opening: OpeningHours = { "1": [["08:30", "18:30"]], "2": [["08:30", "13:00"], ["14:00", "18:00"]] };
  const quals = new Map([["ina", ["Apotheker"]], ["tom", ["Apotheker"]], ["jan", ["PTA"]], ["lea", ["PTA"]]]);
  const rule = (minCount: number, qualification: string | null = null, more: Partial<StaffingRuleInput> = {}): StaffingRuleInput => ({ id: qualification + "-" + minCount, qualification, minCount, days: [1, 2, 3, 4, 5, 6, 7], timeFrom: null, timeTo: null, ...more });
  let id = 0;
  const shift = (date: string, shiftFrom: string, shiftTo: string, userIds: string[], kind: CheckShift["kind"] = "REGULAR"): CheckShift =>
    ({ id: "b" + id++, ...shiftRange({ shiftFrom, shiftTo, dayOfWeek: weekdayOf(date), schedule: isoWeek(date) }), kind, shiftFrom, shiftTo, pauseOption: "PER_SHIFT", pauseValue: 0, creditMinutes: null, userIds });
  const day = (shifts: CheckShift[], rules: StaffingRuleInput[], { date = MON, holidays = [] as string[], open = opening, planned = true } = {}) =>
    tagesBesetzung(date, open, new Set(holidays), needs([date], open, rules, new Set(holidays)), shifts, quals, planned);
  const at = (t: ReturnType<typeof day>, clock: string) => { const [h, m] = clock.split(":").map(Number); return t.stufen.find((s) => s.von <= h * 60 + m && s.bis > h * 60 + m)!; };

  const team = [shift(MON, "08:30", "18:30", ["ina", "jan"]), shift(MON, "08:30", "16:30", ["lea"])];
  const late = day(team, [rule(3)]);
  ok(late.kurz === "ab 16:30 nur 2" && late.luecken[0].text === "16:30 bis 18:30: 1 Person fehlt", "afternoon gap is named in short and in full");
  ok(at(late, "10:00").anzahl === 3 && !at(late, "10:00").luecke && at(late, "17:00").anzahl === 2 && at(late, "17:00").luecke, "curve drops and turns red at the gap");
  ok(day(team, [rule(2)]).kurz === "min. 2 ab 16:30" && day([team[0]], [rule(2)]).kurz === "min. 2", "without a gap the lowest staffing is shown");
  ok(day([team[0], shift(MON, "08:30", "12:00", ["lea"]), shift(MON, "14:00", "18:30", ["lea"])], [rule(3)]).kurz === "12–14 nur 2", "gap at lunch time");
  ok(day([shift(MON, "10:00", "18:30", ["ina"])], [rule(1)]).kurz === "bis 10:00 niemand" && day([], [rule(1)]).kurz === "ganztags niemand", "gap in the morning and on the whole day");

  const pharmacist = day([shift(MON, "08:30", "16:30", ["ina"]), shift(MON, "08:30", "18:30", ["jan", "lea"])], [rule(1, "Apotheker")]);
  ok(pharmacist.kurz === "ab 16:30 ohne Apotheker" && at(pharmacist, "17:00").luecke && at(pharmacist, "17:00").anzahl === 2 && at(pharmacist, "17:00").soll === null, "rule for one profession marks the gap but gives no total minimum");
  ok(pharmacist.luecken[0].text.endsWith("1 Apotheker fehlt") && day(team, [rule(2, "Apotheker, PhiP")]).luecken[0].text.endsWith("1 Apotheker oder PhiP fehlt"), "missing profession is named");
  const both = day(team, [rule(3), rule(2, "Apotheker")]);
  ok(both.luecken.length === 2 && both.kurz.endsWith("(+1)"), "several gaps are counted in the short text");

  const none = day(team, []);
  ok(none.luecken.length === 0 && none.stufen.every((s) => !s.geregelt && s.soll === null) && none.kurz === "min. 2 ab 16:30", "without rules the curve stays neutral");
  ok(day(team, [rule(5)], { holidays: [MON] }).kurz === "Feiertag" && day([], [rule(1)], { date: SUN }).kurz === "geschlossen", "holidays and closed days have no gap");
  ok(day([], [rule(1)], { planned: false }).luecken.length === 0, "a week without any shift is not a gap");
  ok(day(team, [rule(1)], { open: {} }).kurz === "bis zu 3 da", "without opening hours the highest number is shown");

  const TUE = "2027-01-12", split = day([shift(TUE, "08:30", "13:00", ["ina"]), shift(TUE, "14:00", "18:00", ["ina"])], [rule(1)], { date: TUE });
  ok(split.luecken.length === 0 && split.kurz === "min. 1" && !at(split, "13:30").geregelt, "lunch closing is not a gap");
  const duty = shift(SUN, "08:30", "08:30", ["ina"], "NIGHT_DUTY"), after = shift("2027-01-10", "08:30", "08:30", ["tom"], "NIGHT_DUTY");
  ok(day([duty], [rule(1)], { date: SUN }).achse === null && at(day([after], [rule(1)]), "07:00").anzahl === 1 && at(day([after], [rule(1)]), "09:00").anzahl === 0, "night duty reaches into the next morning and does not stretch the axis");
  ok(at(day([shift(MON, "08:30", "14:00", ["ina"]), shift(MON, "12:00", "18:30", ["ina"])], [rule(2)]), "13:00").anzahl === 1, "the same person counts once");
  ok(JSON.stringify(gemeinsameAchse([late])) === '{"von":480,"bis":1140}' && hoechstwert([late]) === 3, "axis covers full hours");

  // Stunden je Person: Ausfaelle getrennt, wie im Stundenkonto.
  const planned = (unavailable: boolean, hoursCount = !unavailable) => ({ shiftFrom: "08:30", shiftTo: "17:00", pauseOption: "PER_SHIFT", pauseValue: 30, creditMinutes: null, bookings: [{ userId: "ina", unavailable, hoursCount }, { userId: "tom" }] }) as any;
  const sums = planStunden([planned(true), planned(false), planned(true)]);
  ok(sums.get("ina")!.stunden === 8 && sums.get("ina")!.ausfall === 16 && sums.get("tom")!.stunden === 24, "hours of shifts someone is absent for are listed separately");
  ok(planStunden([planned(true, true)]).get("ina")!.stunden === 8, "a duty that began before the absence keeps its hours");

  // Kurve und Hinweise ueber dem Plan rechnen gleich.
  const rules = [rule(3), rule(1, "Apotheker"), rule(2, null, { timeFrom: "16:00", timeTo: "20:00" })];
  ok(day(team, rules).luecken.length === coverageIssues(needs([MON], opening, rules, new Set()), team, quals).length, "curve and plan hints report the same gaps");
  console.log("STAFFING: " + n + " checks passed.");
}

export async function staffingTests(t: TestContext) {
  const { check, users } = t;
  const login = async (name: string) => { const s = new t.Session(); await s.login(users[name].email); return s; };
  const admin = await login("admin"), manager = await login("managerA"), employee = await login("staffB"), foreign = await login("foreign");
  // Weit genug in der Zukunft, damit keine andere Testreihe dort plant.
  const week = isoWeek(addDate(berlinDate(), 210)), day = (n: number) => weekDate(week.year, week.weekNumber, n);
  const hours = Object.fromEntries(["1", "2", "3", "4", "5"].map((d) => [d, [["08:30", "18:30"]]]));
  const rule = { qualification: null, minCount: 2, days: [1, 2, 3, 4, 5], timeFrom: null, timeTo: null };
  const branch = (await admin.request("/api/branches", "POST", { name: "Apotheke Kurve", openingHours: hours, rules: [rule] })).branch;
  const path = "/api/branches/" + branch.id + "/staffing?von=" + day(1) + "&bis=" + day(7);
  const load = async (n: number) => (await admin.request(path)).tage[n - 1];
  check(!(await load(1)).geplant && (await load(1)).luecken.length === 0, "unplanned week shows no gaps");

  const plan = (await admin.request("/api/schedules?kw=" + week.weekNumber + "&year=" + week.year + "&standort=" + branch.id)).schedule;
  const make = async (shiftFrom: string, shiftTo: string, more = {}) => (await admin.request("/api/shifts", "POST", { scheduleId: plan.id, dayOfWeek: 1, shiftFrom, shiftTo, maxEmployees: 1, pauseValue: 30, ...more })).shifts[0];
  const book = (shiftId: string, userId: string) => admin.request("/api/bookings", "POST", { shiftId, userId });
  const all = await make("08:30", "18:30"), early = await make("08:30", "16:30");
  await book(all.id, users.staffA.id);
  await book(early.id, users.staffB.id);
  const gap = await load(1);
  check(gap.kurz === "ab 16:30 nur 1" && gap.luecken.length === 1 && gap.luecken[0].anfrage === null && gap.luecken[0].neu && gap.pausen, "gap without a free place leads to a new shift");
  check(gap.personen.length === 2 && gap.personen[0].einsaetze[0].von === 510 && gap.scheduleId === plan.id, "day lists every person with times");
  const pharmacist = await make("16:30", "18:30", { requiredQualifications: ["Apotheker"] });
  const open = await load(1);
  check(open.luecken[0].anfrage.shiftId === pharmacist.id && !open.luecken[0].neu && open.offen[0].plaetze === 1, "a free place in the gap leads to the search for people, and does not count as present");
  const covers = ((await admin.request("/api/schedules/" + plan.id + "/checks")).issues as any[]).filter((i) => i.kind === "coverage").length;
  check(covers === (await admin.request(path)).tage.flatMap((x: any) => x.luecken).length, "same number of gaps as in the plan hints");

  const category = (await admin.request("/api/absences/categories")).categories.find((c: any) => c.id === t.categoryId);
  await admin.request("/api/absences", "POST", { userId: users.staffB.id, categoryId: category.id, dateFrom: day(1), dateTo: day(1), status: "APPROVED" }, 201);
  const absent = await load(1);
  check(absent.kurz === "ganztags nur 1" && absent.personen.some((p: any) => p.userId === users.staffB.id && p.faelltAus), "an absent person is listed but not counted");

  await manager.request(path, "GET", undefined, 404);
  await foreign.request(path, "GET", undefined, 404);
  await admin.request("/api/schedules/" + plan.id, "PATCH", { isPublic: true });
  await admin.request("/api/employees/" + users.staffB.memberId + "/access", "PUT", { kind: "branch", branchId: branch.id, rights: ["VIEW_SCHEDULE"] });
  await employee.request(path, "GET", undefined, 403);
  await admin.request("/api/employees/" + users.managerA.memberId + "/access", "PUT", { kind: "branch", branchId: branch.id, rights: ["VIEW_SCHEDULE"] });
  const seen = (await manager.request(path)).tage[0];
  check(seen.personen.length === 2 && seen.kurz === absent.kurz, "a manager with access sees the curve");
  await admin.request(path.replace(day(7), addDate(day(1), 60)), "GET", undefined, 400);
  await admin.request("/api/branches/" + branch.id + "/staffing?von=x&bis=y", "GET", undefined, 400);
}
