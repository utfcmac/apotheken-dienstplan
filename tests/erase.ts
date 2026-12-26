/** Konto endgueltig loeschen: Danach darf in der ganzen Datenbank nichts mehr zur Person fuehren, der Betrieb rechnet aber weiter richtig. */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { addDate, berlinDate, isoWeek, weekdayOf } from "../src/lib/berlin";
import type { TestContext } from "./permissions";

export async function eraseTests(t: TestContext) {
  const { check, users } = t;
  const login = async (name: string) => { const s = new t.Session(); await s.login(users[name].email); return s; };
  const owner = await login("delOwner"), admin = await login("delAdmin"), manager = await login("delManager"), leaver = await login("delLeaver"), mate = await login("delMate");
  const gone = users.delLeaver, path = "/api/employees/" + gone.memberId, erase = path + "/erase", yes = { confirm: true };
  const today = berlinDate();
  /** Jede Zeile jeder Tabelle als Text. */
  const dump = async () => {
    const tables = await t.query("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'");
    const rows: string[] = [];
    for (const { name } of tables) for (const r of await t.query(`SELECT row_to_json(x)::text AS row FROM "${name}" x`)) rows.push(name + ": " + r.row);
    return rows;
  };

  // --- Ein Betrieb mit Vergangenheit --------------------------------------
  const branch = (await admin.request("/api/branches", "POST", { name: "Löschapotheke", notes: "Schlüssel bei Lena Weggang" })).branch;
  const plans = new Map<string, string>();
  const shift = async (date: string, people: string[], title = "Dienst", maxEmployees = people.length) => {
    const week = isoWeek(date), key = week.year + "-" + week.weekNumber;
    if (!plans.has(key)) {
      const id = (await admin.request(`/api/schedules?kw=${week.weekNumber}&year=${week.year}&standort=${branch.id}`)).schedule.id;
      await admin.request("/api/schedules/" + id, "PATCH", { isPublic: true });
      plans.set(key, id);
    }
    const s = (await admin.request("/api/shifts", "POST", { scheduleId: plans.get(key), dayOfWeek: weekdayOf(date), shiftFrom: "08:00", shiftTo: "12:00", maxEmployees, title })).shifts[0];
    for (const p of people) await admin.request("/api/bookings", "POST", { shiftId: s.id, userId: users[p].id });
    return s.id as string;
  };
  const worked = addDate(today, -20), sick = addDate(today, -19), between = addDate(today, -3), coming = addDate(today, 5);
  const past = await shift(worked, ["delLeaver", "delMate"], "Übergabe an Lena Weggang"), missed = await shift(sick, ["delLeaver"]), late = await shift(between, ["delLeaver"]), next = await shift(coming, ["delLeaver"]);
  const monthOf = (date: string) => `month=${Number(date.slice(5, 7))}&year=${date.slice(0, 4)}`;
  const access = (member: string, data: object) => admin.request("/api/employees/" + users[member].memberId + "/access", "PUT", data);
  await access("delManager", { kind: "branch", branchId: branch.id, rights: ["EDIT_SHIFTS", "HANDLE_REQUESTS", "MANAGE_ISSUES"] });
  await access("delManager", { kind: "staff", memberId: gone.memberId, rights: ["ASSIGN_SHIFTS", "EDIT_PROFILE", "MANAGE_ABSENCES"] });

  // Persoenliche Angaben an allen Stellen, an denen das Programm sie speichert
  await leaver.request(path, "PATCH", { mobile: "0171 3920011", phone: "040 66969011", nickname: "Lenchen" });
  await leaver.request(path + "/contacts", "POST", { label: "Notfallkontakt", value: "0171 3920012", note: "Schwester Brunhilde" }, 201);
  const categoryId = (await admin.request("/api/absences/categories", "POST", { name: "Krank", color: "#336699", isPaid: true }, 201)).category.id;
  const absence = (await leaver.request("/api/absences", "POST", { userId: gone.id, categoryId, dateFrom: sick, dateTo: sick, note: "Löschgrund Eins" }, 201)).absence;
  await admin.request("/api/absences/" + absence.id, "PATCH", { status: "APPROVED", updatedAt: (await admin.request("/api/absences")).absences.find((x: any) => x.id === absence.id).updatedAt });
  // Schon geloeschte Antraege haben Nachrichten hinterlassen.
  const withdrawn = (await leaver.request("/api/absences", "POST", { userId: gone.id, categoryId, dateFrom: addDate(today, 30), dateTo: addDate(today, 30) }, 201)).absence;
  await leaver.request("/api/absences/" + withdrawn.id, "DELETE");
  const mateAbsence = (await mate.request("/api/absences", "POST", { userId: users.delMate.id, categoryId, dateFrom: addDate(today, 40), dateTo: addDate(today, 40) }, 201)).absence;
  const record = (await leaver.request("/api/time", "POST", { type: "MANUAL", userId: gone.id, date: worked, timeFrom: "08:00", timeTo: "12:00", comment: "Löschgrund Zwei" }, 201)).record;
  await leaver.request("/api/time/" + record.id, "PATCH", { timeTo: "12:30", reason: "Löschgrund Drei" });
  await leaver.request("/api/availability", "POST", { date: addDate(today, 9), timeFrom: "08:00", timeTo: "09:00", available: false, note: "Löschgrund Vier" });
  await t.query(`INSERT INTO balance_entries (id, "organizationId", "userId", date, minutes, reason, "createdBy") SELECT 'del-entry', "organizationId", "userId", current_date, 30, 'Löschgrund Fünf', "userId" FROM organization_members WHERE id = $1`, [gone.memberId]);
  await admin.request(path + "/notes", "POST", { text: "Löschgrund Sechs" }, 201);
  await admin.request("/api/employees/" + users.delMate.memberId + "/notes", "POST", { text: "Vertritt Lena Weggang und LENA WEGGANGS Dienste, nicht Lena Weggangsen" }, 201);
  await leaver.request("/api/mod-requests", "POST", { shiftId: next, kind: "SWAP", note: "Löschgrund Sieben" });
  await leaver.request("/api/me/calendar", "POST");
  const phone = await (await fetch(t.base + "/api/app/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: gone.email, password: t.password, device: "Lenas Handy" }) })).json();
  const send = async (from: any, to: string[], subject: string, body = "Text") => (await from.request("/api/messages", "POST", { subject, body, recipientIds: to.map((p) => users[p].id) }, 201)).message.id as string;
  const toOwner = await send(leaver, ["delOwner"], "Von der Person", "Erreichbar unter 0171 3920011, Lena Weggang"), toHer = await send(admin, ["delLeaver"], "An die Person");
  const alone = await send(admin, ["delLeaver"], "Nur noch bei ihr");
  await leaver.request("/api/messages/" + toHer);
  await admin.request("/api/messages/" + alone, "DELETE");
  // Umbenannt: Im Protokoll steht noch der fruehere Name.
  await admin.request(path, "PATCH", { lastName: "Neuname" });
  await access("delManager", { kind: "staff", memberId: gone.memberId, rights: ["VIEW_PROFILE"] });
  const report = async (date: string) => (await admin.request("/api/reporting?" + monthOf(date))).employees as any[];

  // --- Wer darf, und wann --------------------------------------------------
  await admin.request(erase, "GET", undefined, 409);
  await admin.request(erase, "DELETE", yes, 409);
  await admin.request(path, "DELETE");
  // Ausgeschieden vor zehn Tagen: Was danach geplant war, hat die Person nicht gearbeitet.
  await t.query(`UPDATE organization_members SET "deactivatedAt" = now() - interval '10 days' WHERE id = $1`, [gone.memberId]);
  const shiftNow = async (id: string, date: string) => { const w = isoWeek(date); return (await admin.request(`/api/schedules?kw=${w.weekNumber}&year=${w.year}&standort=${branch.id}`)).schedule.shifts.find((s: any) => s.id === id); };
  check((await shiftNow(past, worked)).missing === 0 && (await shiftNow(late, between)).missing === 1, "deactivated people keep their shifts up to that day");
  for (const s of [manager, mate]) { await s.request(erase, "GET", undefined, 403); await s.request(erase, "DELETE", yes, 403); await s.request(path + "/work-times", "GET", undefined, 403); }
  const foreign = await login("foreign");
  await foreign.request(erase, "DELETE", yes, 404);
  await admin.request(erase, "DELETE", {}, 400);
  await admin.request("/api/employees/" + users.delAdmin.memberId + "/erase", "DELETE", yes, 400);
  await admin.request("/api/employees/" + users.delOwner.memberId + "/erase", "DELETE", yes, 400);
  await owner.request("/api/employees/" + users.delAdmin2.memberId, "DELETE");
  await admin.request("/api/employees/" + users.delAdmin2.memberId + "/erase", "DELETE", yes, 403);
  await owner.request("/api/employees/" + users.delAdmin2.memberId + "/erase", "DELETE", yes);
  check((await dump()).every((r) => !r.includes(users.delAdmin2.id)), "the owner erases administrators, nobody else does");

  // --- Rueckfrage und Nachweis --------------------------------------------
  const preview = await admin.request(erase);
  check(preview.lastWorked === worked && preview.keepUntil === String(Number(worked.slice(0, 4)) + 2) + worked.slice(4) && preview.comingShifts === 1 && !preview.sameName && !preview.otherOrgs, "the question names the last working day, the two years and the shifts that open up");
  const csv: string = await admin.request(path + "/work-times"), lines = csv.split("\r\n");
  const german = worked.split("-").reverse().join(".");
  check(lines.length === 3 && lines[1].includes(`"Dienstplan";"${german}";"08:00";"12:00"`) && lines[2].includes(`"Erfasst";"${german}";"08:00";"12:00";"0";"4,00"`) && csv.includes("Neuname"), "working times can be saved with the name before");

  // --- Loeschen ------------------------------------------------------------
  const before = await report(worked), hers = before.find((e) => e.userId === gone.id);
  await admin.request(erase, "DELETE", yes);
  const rows = await dump(), traces = [gone.id, gone.memberId, gone.email, "Weggang", "Neuname", "Lenchen", "Lenas", "Brunhilde", "Löschgrund", "392001", "66969011", absence.id, withdrawn.id, "del-entry"];
  const left = rows.filter((r) => traces.some((x) => r.includes(x)) && !r.includes("Lena Weggangsen"));
  check(!left.length, "nothing in the database leads to the person any more" + (left.length ? ": " + left.join("\n") : ""));
  const note = rows.find((r) => r.includes("Lena Weggangsen"));
  check(note?.includes("Vertritt Gelöschtes Konto und Gelöschtes Konto Dienste, nicht Lena Weggangsen"), "texts lose the name, longer names stay untouched");
  await leaver.request("/api/me", "GET", undefined, 401);
  await new t.Session().loginFails(gone.email, "an erased account cannot sign in");
  check((await fetch(t.base + "/api/app/start", { headers: { Authorization: "Bearer " + phone.token } })).status === 401, "the phone is signed out");
  for (const p of ["", "/erase", "/work-times", "/account", "/access"]) await admin.request(path + p, "GET", undefined, 404);
  await admin.request(erase, "DELETE", yes, 404);

  // --- Der Betrieb rechnet weiter richtig ----------------------------------
  const kept = await shiftNow(past, worked), names = kept.bookings.map((b: any) => b.user.firstName + " " + b.user.lastName).sort();
  check(kept.missing === 0 && names.join() === "Gelöschtes Konto,Kai Kollege" && kept.title === "Übergabe an Gelöschtes Konto", "past shifts stay filled under a neutral name");
  check((await shiftNow(missed, sick)).bookings.length === 0 && (await shiftNow(late, between)).bookings.length === 0, "a place that was empty then is simply empty now, without a reason");
  const open = await shiftNow(next, coming);
  check(open.bookings.length === 0 && open.missing === 1, "coming shifts are open again");
  const after = await report(worked), ghost = after.find((e) => e.lastName === "Gelöschtes Konto");
  check(after.length === before.length && ghost.firstName === "" && ghost.totalMinutes === hers.totalMinutes && ghost.totalMinutes === 240 && ghost.shiftCount >= 1 && ghost.targetMinutes === null && ghost.balanceMinutes === null, "reports keep the hours, without target and balance");
  check(!(await report(addDate(today, 60))).some((e) => e.lastName === "Gelöschtes Konto"), "months without work do not list the erased account");
  check((await admin.request("/api/time?month=" + worked.slice(0, 7))).employees.some((e: any) => e.lastName === "Gelöschtes Konto" && e.records.length === 1), "recorded times stay");
  const list = ["", "?status=all", "?status=inactive"], lists = await Promise.all(list.map((q) => admin.request("/api/employees" + q)));
  check(lists.every((l) => !JSON.stringify(l).includes("Gelöschtes")) && lists[0].counts.inactive === 0, "the list of employees does not know erased accounts");
  check(!JSON.stringify(await admin.request("/api/messages/recipients")).includes("Gelöschtes"), "nobody can write to an erased account");
  const { entries } = await admin.request("/api/audit");
  check(entries[0].action === "Konto endgültig gelöscht" && entries[0].subject === "Gelöschtes Konto" && entries[0].actor === "Ada Verwaltung", "the log shows who erased an account");
  check(entries.some((e: any) => e.action === "Rechte für Gelöschtes Konto: Personalprofil ansehen"), "older entries of the log lose the name");

  // --- Nachrichten ----------------------------------------------------------
  const inbox = (await owner.request("/api/messages")).messages, sent = (await admin.request("/api/messages?folder=sent")).messages;
  const got = inbox.find((m: any) => m.id === toOwner);
  check(got.sender.lastName === "Konto" && got.body === "Erreichbar unter [entfernt], Gelöschtes Konto", "others keep messages of the person without name and number");
  check(sent.find((m: any) => m.id === toHer).recipients[0].isRead && await t.countMessages([alone]) === 0, "senders still see that it was read, messages without a copy are gone");
  check(!inbox.some((m: any) => m.sender.lastName === "Konto" && m.body.includes("Krank")) && inbox.some((m: any) => m.sender.lastName === "Kollege" && m.body.includes("Krank")), "notices about absences of the person are gone, those of others stay");
  check((await mate.request("/api/absences")).absences.some((x: any) => x.id === mateAbsence.id), "absences of others stay");

  // --- Gleicher Name und zweiter Betrieb ------------------------------------
  const twin = users.delTwin, twinPath = "/api/employees/" + twin.memberId;
  await admin.request("/api/employees/" + users.delMate.memberId + "/notes", "POST", { text: "Frag Toni Gleich" }, 201);
  await foreign.request("/api/employees", "POST", { employees: [{ firstName: "Egal", lastName: "Egal", email: twin.email, role: "EMPLOYEE" }] }, 201);
  await admin.request(twinPath + "/contacts", "POST", { label: "Privat", value: "Bleibt drüben" }, 403);
  await admin.request(twinPath, "PATCH", { isActive: false });
  const twinPreview = await admin.request(twinPath + "/erase");
  check(twinPreview.sameName && twinPreview.otherOrgs && twinPreview.lastWorked === null && twinPreview.keepUntil === null && twinPreview.comingShifts === 0, "the question mentions namesakes and other businesses");
  await admin.request(twinPath + "/erase", "DELETE", yes);
  const rest = (await dump()).filter((r) => r.includes(twin.id));
  const [{ org }] = await t.query(`SELECT "organizationId" AS org FROM organization_members WHERE id = $1`, [users.foreign.memberId]);
  check(rest.some((r) => r.startsWith("users: ")) && rest.every((r) => r.startsWith("users: ") || r.includes(org)), "the account stays for the other business only");
  check((await admin.request("/api/employees/" + users.delMate.memberId + "/notes")).some((n: any) => n.text === "Frag Toni Gleich") && (await admin.request("/api/employees?search=Gleich")).members.length === 1, "namesakes keep their name");
}
