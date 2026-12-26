/** Testdaten (prisma/testdaten.ts): ergaenzen nur, laufen einmal, verschicken nichts und passen zu den Planungsregeln. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { contractInclude, contractsOf, vacationDays } from "../src/lib/balance";
import { addDate, isoWeek, shiftRange } from "../src/lib/berlin";
import { messageNumber } from "../src/lib/contacts";
import { assignmentObstacles, loadAssignmentData } from "../src/lib/planning";
import { pruefeAdresse, testdaten } from "../prisma/testdaten";

const PORT = 55441;
/** Fester Tag: Wie viele Anfragen entstehen, haengt vom Kalender ab. */
const HEUTE = "2026-12-26";

export async function testdatenTests(migrations: string[]) {
  let n = 0;
  const ok = (value: unknown, message: string) => { assert.ok(value, message); n++; console.log("PASS: " + message); };
  for (const url of [undefined, "", "postgresql://a:b@postgres:5432/dienstplan", "postgresql://a:b@localhost.example.org/x", "postgresql://a:b@192.168.1.5/x"]) assert.throws(() => pruefeAdresse(url));
  pruefeAdresse("postgresql://a:b@127.0.0.1:17115/dienstplan");
  ok(true, "sample data only runs against a database on this machine");

  const sql = new PGlite();
  for (const m of migrations) await sql.exec(m);
  const socket = new PGLiteSocketServer({ db: sql, host: "127.0.0.1", port: PORT });
  await socket.start();
  const url = `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres`;
  const connect = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 1 }) });
  let db = connect();
  try {
    const real = await db.organization.create({ data: { name: "Echte Apotheke" } });
    await assert.rejects(testdaten(db, { schreiben: true, passwort: "x", heute: HEUTE }), /nicht die erfundene/);
    await db.organization.delete({ where: { id: real.id } });
    ok(await db.user.count() === 0, "any other pharmacy is refused and stays untouched");
    await db.$disconnect();

    const seed = spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs", "prisma/seed.ts"], { env: { ...process.env, DATABASE_URL: url, DEMO_PASSWORD: "Demo-nur-fuer-tests-1a" }, stdio: "ignore" });
    assert.equal((await once(seed, "exit"))[0], 0);
    db = connect();

    // Eigene Eintraege, wie sie beim Ausprobieren entstehen.
    const org = await db.organization.findFirstOrThrow({ include: { branches: true, absenceCategories: true } }), heute = HEUTE;
    const [tom, lea] = await Promise.all(["tom", "lea"].map((x) => db.user.findUniqueOrThrow({ where: { email: x + "@example.org" } })));
    await db.user.update({ where: { id: lea.id }, data: { mobile: "0171 3920099" } });
    const woche = isoWeek(addDate(heute, 7)), eigenerTag = addDate(heute, 20);
    await db.schedule.create({ data: { organizationId: org.id, branchId: org.branches[0].id, ...woche, isPublic: true, shifts: { create: { requiredQualifications: ["Apotheker"], dayOfWeek: 1, shiftFrom: "09:00", shiftTo: "12:00", title: "Eigene Schicht", bookings: { create: { userId: tom.id } } } } } });
    // Einen leeren Plan fuellt schon der erste Lauf.
    const leererPlan = await db.schedule.create({ data: { organizationId: org.id, branchId: org.branches[0].id, ...isoWeek(addDate(heute, -14)) } });
    await db.absence.create({ data: { userId: lea.id, categoryId: org.absenceCategories.find((c) => c.name === "Urlaub")!.id, dateFrom: new Date(eigenerTag), dateTo: new Date(addDate(eigenerTag, 9)), note: "Eigener Urlaub" } });
    await db.absence.create({ data: { userId: tom.id, categoryId: org.absenceCategories.find((c) => c.name === "Urlaub")!.id, dateFrom: new Date("2026-05-18"), dateTo: new Date("2026-05-20"), status: "APPROVED" } });
    await db.timeRecord.create({ data: { userId: tom.id, organizationId: org.id, date: new Date(addDate(heute, -3)), type: "MANUAL", timeFrom: "08:00", timeTo: "12:00" } });
    await db.timeSettings.create({ data: { organizationId: org.id, balanceSource: "PLANNED" } });
    await db.organizationMember.updateMany({ where: { userId: lea.id }, data: { balanceStart: new Date("2026-12-01"), balanceStartMinutes: 300 } });

    const tables = (await sql.query<{ t: string }>("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public'")).rows.map((r) => r.t);
    const all = async () => Object.fromEntries(await Promise.all(tables.map(async (t) => [t, (await sql.query<{ x: string }>(`SELECT to_jsonb(r)::text AS x FROM "${t}" r`)).rows.map((r) => r.x)]))) as Record<string, string[]>;
    const before = await all();
    const preview = await testdaten(db, { schreiben: false, passwort: "x", heute: HEUTE });
    assert.deepEqual(await all(), before);
    ok(preview.neu && preview.bericht.length > 5, "the preview changes nothing");

    const run = await testdaten(db, { schreiben: true, passwort: "Demo-nur-fuer-tests-1a", heute: HEUTE }), after = await all();
    assert.deepEqual(run.bericht, preview.bericht);
    const filled: string[] = [];
    for (const t of tables) {
      const now = new Set(after[t]);
      for (const row of before[t].filter((x) => !now.has(x)).map((x) => JSON.parse(x) as Record<string, unknown>)) {
        const next = after[t].map((x) => JSON.parse(x) as Record<string, unknown>).find((x) => x.id === row.id);
        assert.ok(next, "deleted from " + t);
        for (const k of Object.keys(row).filter((k) => k !== "updatedAt" && JSON.stringify(row[k]) !== JSON.stringify(next[k]))) { if (row.id !== leererPlan.id || k !== "isPublic") assert.equal(row[k], null, t + "." + k); filled.push(k); }
      }
    }
    const leaNow = await db.user.findUniqueOrThrow({ where: { id: lea.id }, include: { memberships: true } });
    ok([...new Set(filled)].sort().join() === "balanceStart,isPublic,mobile" && leaNow.mobile === "0171 3920099" && leaNow.memberships[0].balanceStartMinutes === 300, "existing entries stay exactly as they were, only empty numbers and account starts are filled and the empty past plan is published");
    ok(await db.shift.count({ where: { scheduleId: leererPlan.id } }) > 20 && (await db.schedule.findUniqueOrThrow({ where: { id: leererPlan.id } })).isPublic, "a past plan without a single shift is filled and published");
    const members = await db.organizationMember.findMany({ include: { ...contractInclude, vacationYears: true, user: { include: { absences: { where: { status: { not: "DECLINED" } }, include: { category: true } } } } } });
    const holidays = new Set((await db.holiday.findMany()).map((h) => h.date.toISOString().slice(0, 10)));
    // Offene Antraege zaehlen mit, als waeren sie genehmigt.
    const left = (m: (typeof members)[number], y: number) => { const special = m.vacationYears.find((v) => v.year === y); return (special?.days ?? m.vacationDays!) + (special?.carryOver ?? 0) - vacationDays(contractsOf(m), m.user.absences.map((x) => ({ from: x.dateFrom.toISOString().slice(0, 10), to: x.dateTo.toISOString().slice(0, 10), usesBalance: x.category.usesBalance, isVacation: x.category.isVacation, approved: x.category.isVacation || x.status === "APPROVED" })), holidays, y, true); };
    const rest = members.map((m) => [m.user.firstName, left(m, 2026), left(m, 2027)] as const);
    ok(rest.every(([, a, b]) => a >= 0 && b >= 0) && rest.find(([name]) => name === "Tom")![1] === 0, "nobody gets more vacation than they are entitled to, own entries included");
    const inWoche = await db.shift.findMany({ where: { schedule: woche } });
    ok(inWoche.length === 5 && inWoche.filter((s) => !s.id.startsWith("testdaten-")).length === 1, "a week that already has a plan only gets a few extra shifts");
    assert.deepEqual((await testdaten(db, { schreiben: true, passwort: "x", heute: HEUTE })).neu, false);
    assert.deepEqual(await all(), after);
    ok(true, "a second run changes nothing");

    ok(await db.message.count() > 10 && await db.messageRecipient.count({ where: { deliveredAt: null } }) === 0, "no message is left for e-mail or push");
    const people = await db.user.findMany();
    ok(people.length === 15 && people.every((p) => p.email.endsWith("@example.org") && (p.mobile || p.phone) && (!p.mobile || /^0171 39200\d\d$/.test(p.mobile)) && (!p.phone || /^040 66969\d{3}$/.test(p.phone))), "only invented people with reserved addresses and phone numbers");
    ok(await db.appSession.count() + await db.pushDevice.count() === 0, "no devices are registered");

    const shifts = await db.shift.findMany({ include: { schedule: true, bookings: true, offers: true, modRequests: true } });
    const data = await loadAssignmentData(db, org.id, shifts, people.map((p) => p.id)), odd: string[] = [];
    let away = 0, absent = 0;
    for (const s of shifts) {
      if (s.bookings.length > s.maxEmployees) odd.push("overbooked " + s.id);
      for (const b of s.bookings) for (const o of assignmentObstacles(data, s, b.userId)) {
        if (o.kind === "absent" && o.category === "Krank") absent++;
        else if (o.kind === "away" && b.stepsIn) away++;
        else odd.push(`${shiftRange(s).date} ${o.text}`);
      }
      for (const userId of [...s.offers.filter((o) => o.state === "OPEN").map((o) => o.userId), ...s.modRequests.filter((r) => r.state === "OPEN").map((r) => (r.kind === "TAKEOVER" ? r.userId : r.targetUserId)).filter((x): x is string => !!x)])
        for (const o of assignmentObstacles(data, s, userId)) odd.push(`request ${shiftRange(s).date} ${o.text}`);
    }
    assert.deepEqual(odd, []);
    ok(absent > 0 && away === 1, "everyone fits their shifts except for sick leave and one agreed stand-in");
    // Ersatz suchen: In den naechsten Tagen gibt es fuer jeden fehlenden Platz jemanden, den man anrufen oder anschreiben kann.
    const gaps = shifts.filter((s) => { const d = shiftRange(s).date; return d > heute && d <= addDate(heute, 7) && (s.bookings.length < s.maxEmployees || s.bookings.some((b) => assignmentObstacles(data, s, b.userId).some((o) => o.kind === "absent"))); });
    const reach = (s: (typeof shifts)[number]) => people.filter((p) => !s.bookings.some((b) => b.userId === p.id) && !assignmentObstacles(data, s, p.id).length && messageNumber(p));
    const own = shifts.find((s) => s.title === "Eigene Schicht")!;
    ok(gaps.length >= 4 && gaps.every((s) => reach(s).length > 0) && reach(own).length > 0, "for every gap in the next days someone suitable can be called or messaged");
    ok(await db.shiftOffer.count({ where: { state: "OPEN" } }) > 0 && await db.modRequest.count({ where: { state: "OPEN" } }) > 3 && await db.absence.count({ where: { status: "PENDING" } }) > 4, "there are open requests to decide");

    // Stand der ersten Fassung: Wochenplaene ohne Schichten (KW 44, 45, 49 bis 52) blieben leer, das Soll lief trotzdem weiter.
    const leer = [0, -7, -14, -21, -49, -56].map((d) => isoWeek(addDate(heute, d)));
    const wochen = await db.schedule.findMany({ where: { OR: leer } }), kws = wochen.map((w) => w.id), notizPlan = wochen.find((w) => w.weekNumber === 44)!.id;
    const tage = new Set(shifts.filter((s) => kws.includes(s.scheduleId)).map((s) => shiftRange(s).date));
    const zeiten = { id: { startsWith: "testdaten-" }, date: { in: [...tage].map((d) => new Date(d)) } };
    const ohnePlaene = (x: Record<string, string[]>): Record<string, string[]> => ({ ...x, schedules: [] });
    for (const [quelle, entwurf, notiz] of [["RECORDED", false, false], ["PLANNED", true, false], ["PLANNED", true, true]] as const) {
      const name = `${quelle === "PLANNED" ? "planned" : "recorded"} hours, ${entwurf ? "drafts" : "published plans"}${notiz ? ", one with a note" : ""}: `;
      await db.shift.deleteMany({ where: { scheduleId: { in: kws } } });
      await db.timeCorrection.deleteMany({ where: { record: zeiten } });
      await db.timeRecord.deleteMany({ where: zeiten });
      await db.serverSetting.delete({ where: { key: "testdaten-nachtrag" } });
      await db.schedule.updateMany({ where: { id: { in: kws } }, data: { isPublic: !entwurf } });
      if (notiz) await db.briefing.create({ data: { scheduleId: notizPlan, text: "Eigene Notiz" } });
      await db.timeSettings.update({ where: { organizationId: org.id }, data: { balanceSource: quelle } });
      const konten = await db.organizationMember.updateMany({ where: { balanceStart: { not: null }, userId: { not: lea.id } }, data: { balanceStart: new Date("2026-10-26") } });
      const old = await all(), look = await testdaten(db, { schreiben: false, passwort: "x", heute: HEUTE });
      assert.deepEqual(await all(), old);
      const fill = await testdaten(db, { schreiben: true, passwort: "x", heute: HEUTE }), filled2 = await all();
      assert.deepEqual(fill, look);
      const danach = await db.schedule.findMany({ where: { id: { in: kws } }, include: { _count: { select: { shifts: { where: { bookings: { some: {} } } } } } } });
      ok(fill.neu && danach.length === 6 && danach.every((w) => w._count.shifts > 20), name + "empty past weeks are filled afterwards, with a preview");
      const genannt = fill.bericht.find((z) => z.includes("veröffentlicht"));
      ok(danach.every((w) => w.isPublic === !(notiz && w.id === notizPlan)) && (entwurf ? genannt!.endsWith(`KW ${notiz ? "" : "44, "}45, 49, 50, 51, 52`) : !genannt), name + "they are published, which the preview says");
      if (notiz) continue;
      const vorher = ohnePlaene(old), jetzt = ohnePlaene(filled2);
      ok(tables.every((t) => { const now = new Set(jetzt[t]); return vorher[t].every((row) => now.has(row)); }) && old.schedules.filter((row) => !filled2.schedules.includes(row)).length === (entwurf ? 6 : 0) && ["messages", "message_recipients", "time_settings"].every((t) => old[t].length === filled2[t].length), name + "no other entry changes and nobody gets a message");
      const grenzen = fill.bericht.join().match(/zwischen ([−+])([\d,]+) Std\. und ([−+])([\d,]+) Std\./)!;
      ok(await db.organizationMember.count({ where: { balanceStart: new Date("2026-10-26") } }) === konten.count && !fill.bericht.join().includes("beginnt erst") && [grenzen[2], grenzen[4]].every((x) => Number(x.replace(",", ".")) <= 25), name + "the accounts are plausible again without a later start");
      assert.equal((await testdaten(db, { schreiben: true, passwort: "x", heute: HEUTE })).neu, false);
      assert.deepEqual(await all(), filled2);
      ok(true, name + "filling them twice changes nothing");
    }
    console.log(`PASS: Testdaten (${n} checks)`);
  } finally {
    await db.$disconnect();
    await socket.stop();
    await sql.close();
  }
}
