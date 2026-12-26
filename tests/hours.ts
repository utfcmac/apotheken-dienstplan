/* eslint-disable @typescript-eslint/no-explicit-any */
/** Ueber- und Minusstunden ohne Zeiterfassung. */
import { addDate, berlinDate } from "../src/lib/berlin";
import type { TestContext } from "./permissions";

export async function hoursTests(t: TestContext) {
  const { check, users } = t, path = "/api/balance-entries", person = users.loner;
  const login = async (name: string) => { const s = new t.Session(); await s.login(users[name].email); return s; };
  const admin = await login("admin"), own = await login("loner"), manager = await login("managerA"), other = await login("staffA"), foreign = await login("foreign");
  const rights = (list: string[]) => admin.request("/api/employees/" + users.managerA.memberId + "/access", "PUT", { kind: "staff", memberId: person.memberId, rights: list });
  const source = (balanceSource: string) => admin.request("/api/settings", "PATCH", { timeSettings: { balanceSource } });
  const start = addDate(berlinDate(), -10), day = addDate(berlinDate(), -2), german = day.split("-").reverse().join(".");
  await admin.request("/api/employees/" + person.memberId + "/account", "PUT", { balanceStart: start, balanceStartMinutes: 0 });
  const balance = async () => (await own.request("/api/employees/" + person.memberId + "/account")).hours.balanceMinutes as number;
  const list = async (s = own) => (await s.request(path + "?memberId=" + person.memberId));
  const report = (more = {}, s = own, expected = 200) => s.request(path, "POST", { date: day, minutes: 90, reason: "Lieferung kam später", ...more }, expected);
  const { token } = await (await fetch(t.base + "/api/app/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: person.email, password: t.password, device: "Stundenhandy" }) })).json();
  const app = async () => (await fetch(t.base + "/api/app/start", { headers: { Authorization: "Bearer " + token } })).json() as any;

  // Zaehlen erfasste Zeiten, gibt es keine Meldungen.
  await report({}, own, 409);
  check(!(await list()).enabled && (await app()).hours === null, "overtime reports are off while recorded times count");

  await source("PLANNED");
  const before = await balance(), first = (await report()).entry;
  check(first.status === "PENDING" && await balance() === before, "reported overtime does not count before approval");
  await report({}, own, 409);
  check(true, "the same report is not stored twice");
  for (const wrong of [{ minutes: 0 }, { minutes: 1.5 }, { minutes: 1441 }, { reason: " " }, { date: addDate(berlinDate(), 1) }, { date: addDate(start, -1) }, { date: "2026-02-30" }]) await report(wrong, own, 400);
  await report({ memberId: users.staffA.memberId }, own, 404);

  // Rechte
  await own.request(path + "/" + first.id, "PATCH", { status: "APPROVED" }, 403);
  await other.request(path + "/" + first.id, "PATCH", { status: "APPROVED" }, 404);
  await other.request(path + "/" + first.id, "DELETE", undefined, 404);
  await foreign.request(path + "/" + first.id, "PATCH", { status: "APPROVED" }, 404);
  await foreign.request(path + "?memberId=" + person.memberId, "GET", undefined, 404);
  await rights(["VIEW_PROFILE", "VIEW_HOURS"]);
  await manager.request(path + "/" + first.id, "PATCH", { status: "APPROVED" }, 404);
  check(!(await manager.request(path)).entries.length, "managers without the right see no reports");
  await rights(["EDIT_PROFILE"]);
  const waiting = await manager.request(path);
  check(waiting.enabled && waiting.entries.length === 1 && waiting.entries[0].user.firstName === person.firstName && (await manager.request("/api/dashboard")).counts.pendingHours === 1, "responsible manager sees the report");

  // Entscheiden
  await manager.request(path + "/" + first.id, "PATCH", { status: "APPROVED" });
  check(await balance() === before + 90, "approved overtime changes the account");
  await manager.request(path + "/" + first.id, "PATCH", { status: "DECLINED" }, 409);
  await own.request(path + "/" + first.id, "DELETE", undefined, 409);
  const inbox = JSON.stringify(await own.request("/api/messages"));
  check(inbox.includes("Überstunden genehmigt"), "person is told about the decision");
  const told = async () => (await app()).news.filter((n: any) => n.title === "Überstunden genehmigt" && n.text.includes(german) && !("body" in n));
  const news = await told();
  check(news.length === 1 && news[0].link === "/time#stunden-" + first.id && !Number.isNaN(Date.parse(news[0].at)), "open app learns about the decision without push");
  await own.request("/api/messages/" + news[0].id);
  check(!(await told()).length, "messages read in the browser are not announced again");
  const second = (await report({ minutes: -30, reason: "Früher gegangen" })).entry;
  await admin.request(path + "/" + second.id, "PATCH", { status: "DECLINED" });
  check(await balance() === before + 90, "declined hours do not count");
  const third = (await report({ minutes: 15 })).entry;
  await own.request(path + "/" + third.id, "DELETE");
  check((await list()).entries.map((e: any) => e.status).sort().join() === "APPROVED,DECLINED", "open report can be withdrawn, decided ones stay");

  // Direkt buchen
  const paid = (await report({ memberId: person.memberId, minutes: -60, reason: "Ausgezahlt" }, manager)).entry;
  check(paid.status === "APPROVED" && await balance() === before + 30, "management books hours directly");
  await admin.request("/api/employees/" + users.managerA.memberId + "/account", "PUT", { balanceStart: start, balanceStartMinutes: 0 });
  const self = (await report({}, manager)).entry;
  await manager.request(path + "/" + self.id, "PATCH", { status: "APPROVED" }, 403);
  check(self.status === "PENDING", "managers never approve their own hours");
  await report({ date: berlinDate(), minutes: 45, reason: "Heute länger" });
  const phone = (await app()).hours;
  check(phone.start === start && phone.balanceMinutes === before + 30 && phone.entries.length === 4 && phone.entries[0].minutes === 45 && phone.entries[0].status === "PENDING", "app shows account and reports");
  check((await own.request("/api/messages").then(JSON.stringify)).includes(german), "messages name the day");

  await source("RECORDED");
  check(!(await list()).enabled && !(await list()).entries.length && (await manager.request("/api/dashboard")).counts.pendingHours === null, "switching to recorded times hides the reports");
}
