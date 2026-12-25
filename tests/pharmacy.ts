/* eslint-disable @typescript-eslint/no-explicit-any */
/** Apothekenfunktionen ueber die echte Schnittstelle, in einem eigenen Betrieb. */
import { addDate, berlinDate, isoWeek, weekDate } from "../src/lib/berlin";
import type { TestContext } from "./permissions";

export async function pharmacyTests(t: TestContext) {
  const { check, users } = t;
  const session = () => new t.Session();
  const admin = session(), mA = session(), foreign = session();
  await admin.login(users.admin.email);
  await mA.login(users.managerA.email);
  await foreign.login(users.foreign.email);
  // Weit genug in der Zukunft, damit keine andere Testreihe dort plant.
  const week = isoWeek(addDate(berlinDate(), 70)), monday = weekDate(week.year, week.weekNumber), day = (n: number) => addDate(monday, n - 1);
  const hours = Object.fromEntries(["1", "2", "3", "4", "5"].map((d) => [d, [["08:30", "18:30"]]]));
  const rule = { qualification: "Apotheker", minCount: 1, days: [1, 2, 3, 4, 5], timeFrom: null, timeTo: null };
  await admin.request("/api/branches", "POST", { name: "Falsch", openingHours: { "1": [["18:00", "08:00"]] } }, 400);
  const branch = (await admin.request("/api/branches", "POST", { name: "Apotheke am Markt", openingHours: hours, rules: [rule] })).branch;
  check((await admin.request("/api/branches")).branches.find((b: any) => b.id === branch.id).staffingRules.length === 1, "location stores opening hours and staffing rules");
  await foreign.request("/api/branches", "PATCH", { id: branch.id, rules: [] }, 404);

  // Personal
  const [ap, pta] = [users.staffA, users.staffB];
  await admin.request("/api/employees/" + ap.memberId, "PATCH", { qualifications: ["Apotheker"] });
  await admin.request("/api/employees/" + pta.memberId, "PATCH", { qualifications: ["PTA"] });
  const start = addDate(berlinDate(), -14);
  await admin.request("/api/employees/" + pta.memberId + "/contracts", "POST", { validFrom: start, hoursPerWeek: 20, workDays: [] }, 400);
  await admin.request("/api/employees/" + pta.memberId + "/contracts", "POST", { validFrom: start, hoursPerWeek: 20, workDays: [1, 2, 3, 4, 5] });
  await foreign.request("/api/employees/" + pta.memberId + "/account", "GET", undefined, 404);
  await foreign.request("/api/employees/" + pta.memberId + "/contracts", "POST", { validFrom: start, hoursPerWeek: 1, workDays: [1] }, 404);
  await admin.request("/api/employees/" + pta.memberId + "/account?year=" + week.year, "PUT", { balanceStart: start, balanceStartMinutes: 600, vacationDays: 30, carryOver: 2 });
  const account = await admin.request("/api/employees/" + pta.memberId + "/account?year=" + week.year);
  check(account.contract.hoursPerWeek === 20 && account.contracts.length === 2 && account.vacation.remaining === 32, "contract history and vacation entitlement with carry-over");
  check(account.hours.balanceMinutes <= 600 && account.hours.start === start, "hours account starts with the opening balance");

  // Plan
  const path = "/api/schedules?kw=" + week.weekNumber + "&year=" + week.year + "&standort=" + branch.id;
  const plan = (await admin.request(path)).schedule, make = async (data: any, expected = 200) => (await admin.request("/api/shifts", "POST", { scheduleId: plan.id, dayOfWeek: 1, shiftFrom: "08:30", shiftTo: "18:30", maxEmployees: 1, pauseValue: 60, ...data }, expected)).shifts?.[0];
  const issues = async () => (await admin.request("/api/schedules/" + plan.id + "/checks")).issues as any[];
  check((await issues()).filter((i) => i.kind === "coverage").length === 5, "empty week reports every opening day without pharmacist");
  await make({ shiftFrom: "08:30", shiftTo: "08:30" }, 400);
  const duty = await make({ dayOfWeek: 6, kind: "NIGHT_DUTY", shiftFrom: "08:30", shiftTo: "08:30", creditMinutes: 390, pauseValue: 0 });
  check(duty.endsNextDay && duty.kind === "NIGHT_DUTY" && duty.creditMinutes === 390, "24 hour night duty can be planned");
  const mon = await make({}), eve = await make({ shiftFrom: "18:30", shiftTo: "23:59", pauseValue: 0 }), tue = await make({ dayOfWeek: 2, shiftFrom: "05:00", shiftTo: "08:30", pauseValue: 0 });
  const book = (shiftId: string, userId: string, expected = 200) => admin.request("/api/bookings", "POST", { shiftId, userId }, expected);
  check((await book(mon.id, ap.id)).warnings.length === 0, "normal assignment has no warnings");
  const late = await book(eve.id, ap.id);
  check(late.warnings.some((w: string) => w.includes("Arbeitszeit an einem Tag")), "assignment succeeds and warns about the daily limit");
  const early = await book(tue.id, ap.id);
  check(early.warnings.some((w: string) => w.includes("Ruhe")), "assignment succeeds and warns about rest");
  check(!early.warnings.some((w: string) => w.includes("Arbeitszeit an einem Tag")), "warnings of another day are not repeated");
  check((await issues()).filter((i) => i.kind === "coverage").length === 4, "pharmacist closes the gap on Monday");
  const extra = await make({ requiredQualifications: ["Apotheker"], dayOfWeek: 3 });
  await book(extra.id, pta.id, 409);
  check(true, "PTA is still rejected for a pharmacist shift");
  await mA.request("/api/schedules/" + plan.id + "/checks", "GET", undefined, 404);
  await mA.request("/api/schedules/" + plan.id + "/auto-plan", "POST", {}, 404);
  await mA.request("/api/schedules/" + plan.id + "/copy-week", "POST", { weeks: 1 }, 404);
  await foreign.request("/api/schedules/" + plan.id + "/checks", "GET", undefined, 404);

  // Automatische Planung
  for (const id of [eve.id, tue.id]) await admin.request("/api/shifts/" + id, "DELETE");
  await make({ dayOfWeek: 4 });
  const proposal = await admin.request("/api/schedules/" + plan.id + "/auto-plan", "POST", { overtimeHours: 0 });
  const byShift = new Map<string, any>(proposal.proposals.map((p: any) => [p.shiftId, p]));
  check(byShift.get(extra.id)?.userId === ap.id, "automatic plan puts the pharmacist into the pharmacist shift");
  check((await admin.request(path)).schedule.shifts.find((s: any) => s.id === extra.id).bookings.length === 0, "a proposal changes nothing");
  await admin.request("/api/schedules/" + plan.id + "/auto-plan", "PUT", { assignments: [{ shiftId: "fremd", userId: ap.id }] }, 400);
  const applied = await admin.request("/api/schedules/" + plan.id + "/auto-plan", "PUT", { assignments: proposal.proposals.map(({ shiftId, userId }: any) => ({ shiftId, userId })) });
  check(applied.assigned === proposal.proposals.length && !applied.failed.length, "proposal can be applied completely");

  // Woche kopieren; am Mittwoch der Folgewoche fehlt der Apotheker
  const category = (await admin.request("/api/absences/categories", "POST", { name: "Jahresurlaub", color: "#22c55e", isPaid: true, isVacation: true }, 201)).category;
  await admin.request("/api/absences", "POST", { userId: ap.id, categoryId: category.id, dateFrom: day(10), dateTo: day(10), status: "APPROVED" }, 201);
  const copy = await admin.request("/api/schedules/" + plan.id + "/copy-week", "POST", { weeks: 2, every: 1, withPeople: true });
  check(copy.created.length === 2 && copy.unassigned >= 1, "week copied, unavailable people left open");
  check((await admin.request("/api/schedules/" + plan.id + "/copy-week", "POST", { weeks: 2 })).skipped.length === 2, "already planned weeks are never overwritten");
  const next = isoWeek(day(8)), copied = (await admin.request("/api/schedules?kw=" + next.weekNumber + "&year=" + next.year + "&standort=" + branch.id)).schedule;
  check(!copied.isPublic && copied.shifts.find((s: any) => s.dayOfWeek === 6).kind === "NIGHT_DUTY" && copied.shifts.find((s: any) => s.dayOfWeek === 1).bookings.length === 1, "copied week is a draft with people and shift types");

  // Passwoerter
  const viewer = session();
  await viewer.login(users.loner.email);
  await viewer.request("/api/me/password", "POST", { current: "falsch", next: "NeuesPasswort2027" }, 403);
  await viewer.request("/api/me/password", "POST", { current: t.password, next: "kurz" }, 400);
  await viewer.request("/api/me/password", "POST", { current: t.password, next: "NeuesPasswort2027" });
  await viewer.request("/api/me", "GET", undefined, 401);
  check(true, "changing the password ends existing sessions");
  await mA.request("/api/employees/" + users.loner.memberId + "/invite", "POST", undefined, 403);
  const link = await admin.request("/api/employees/" + users.loner.memberId + "/invite", "POST"), token = new URL(link.url).searchParams.get("token");
  await session().request("/api/auth/activate", "POST", { token, password: t.password });
  await session().request("/api/auth/activate", "POST", { token, password: t.password }, 400);
  await viewer.login(users.loner.email);
  check((await viewer.request("/api/me")).user.id === users.loner.id, "reset link sets a new password exactly once");
  check((await viewer.request("/api/employees/" + users.loner.memberId + "/account")).hours.balanceMinutes !== undefined, "everyone sees the own account");
  await viewer.request("/api/employees/" + users.loner.memberId + "/account", "PUT", { balanceStartMinutes: 6000 }, 404);
  check(true, "nobody changes the own account without permission");
}
