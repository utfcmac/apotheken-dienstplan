/**
 * Beispieldaten zum Ausprobieren: eine erfundene Apotheke mit acht Personen.
 * Nur fuer leere Testdatenbanken. Das Passwort kommt aus DEMO_PASSWORD oder
 * wird zufaellig erzeugt und einmal ausgegeben.
 */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { PrismaClient, type OrgRole } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";
import { DEFAULT_ABSENCE_CATEGORIES, DEFAULT_OPENING_HOURS } from "../src/lib/defaults";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

const PEOPLE: { first: string; last: string; job: string; hours: number; days: number[]; role: OrgRole }[] = [
  { first: "Ina", last: "Beispiel", job: "Apotheker", hours: 40, days: [1, 2, 3, 4, 5], role: "OWNER" },
  { first: "Tom", last: "Muster", job: "Apotheker", hours: 40, days: [1, 2, 3, 4, 5, 6], role: "EMPLOYEE" },
  { first: "Lea", last: "Probe", job: "PTA", hours: 40, days: [1, 2, 3, 4, 5], role: "EMPLOYEE" },
  { first: "Max", last: "Demo", job: "PTA", hours: 30, days: [1, 2, 4, 5], role: "EMPLOYEE" },
  { first: "Eva", last: "Test", job: "PTA", hours: 20, days: [1, 3, 5], role: "EMPLOYEE" },
  { first: "Jan", last: "Fiktiv", job: "PTA", hours: 40, days: [1, 2, 3, 4, 5, 6], role: "EMPLOYEE" },
  { first: "Mia", last: "Erfunden", job: "PKA", hours: 40, days: [1, 2, 3, 4, 5], role: "EMPLOYEE" },
  { first: "Ben", last: "Platzhalter", job: "PKA", hours: 20, days: [2, 4, 6], role: "EMPLOYEE" },
];

async function main() {
  if (await db.organization.count()) throw new Error("Die Datenbank enthält bereits einen Betrieb. Beispieldaten nur in eine leere Datenbank einspielen.");
  const password = process.env.DEMO_PASSWORD || "Demo-" + randomBytes(9).toString("base64url") + "1a";
  const passwordHash = await bcrypt.hash(password, 12);
  const org = await db.organization.create({
    data: {
      name: "Muster-Apotheke",
      divisions: { create: { title: "Alle", isSystem: true } },
      absenceCategories: { create: DEFAULT_ABSENCE_CATEGORIES },
    },
  });
  const branch = await db.branch.create({ data: { organizationId: org.id, name: "Hauptapotheke", openingHours: DEFAULT_OPENING_HOURS } });
  await db.staffingRule.create({ data: { organizationId: org.id, branchId: branch.id, qualification: "Apotheker", minCount: 1 } });
  for (const p of PEOPLE) {
    const user = await db.user.create({
      data: {
        firstName: p.first, lastName: p.last, email: p.first.toLowerCase() + "@example.org", passwordHash,
        memberships: { create: { organizationId: org.id, role: p.role, isActivated: true, position: p.job, qualifications: [p.job], targetHoursPerWeek: p.hours, workDays: p.days, vacationDays: 30 } },
      },
      include: { memberships: { select: { id: true } } },
    });
    // Ohne diese Freigabe saehe im Team niemand offene Schichten und Tauschangebote der anderen.
    if (p.role === "EMPLOYEE") await db.branchAccess.create({ data: { organizationId: org.id, memberId: user.memberships[0].id, branchId: branch.id, rights: ["REQUEST_SHIFTS"] } });
  }
  console.log("Beispielapotheke angelegt. Anmeldung: ina@example.org / " + password);
}

main()
  .catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; })
  .finally(() => db.$disconnect());
