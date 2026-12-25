import { api } from "@/lib/api";
import { requireAccess } from "@/lib/access";
import { berlinDate } from "@/lib/berlin";
import { db } from "@/lib/db";
import { vacationAccount } from "@/lib/balance";

const iso = (d: Date) => d.toISOString().slice(0, 10);
/** Eigene Abwesenheiten fuer die App. Wie bei /api/app/start gilt: Felder nur ergaenzen. */
export async function GET() {
  return api(async () => {
    const a = await requireAccess(), today = berlinDate(), year = Number(today.slice(0, 4));
    const [categories, absences, vacation] = await Promise.all([
      db.absenceCategory.findMany({ where: { organizationId: a.orgId }, orderBy: [{ isVacation: "desc" }, { name: "asc" }], select: { id: true, name: true, isVacation: true } }),
      db.absence.findMany({ where: { userId: a.userId, category: { organizationId: a.orgId }, dateTo: { gte: new Date(year + "-01-01") } }, include: { category: { select: { name: true } } }, orderBy: { dateFrom: "asc" } }),
      vacationAccount(a.orgId, a.userId, [year, year + 1]),
    ]);
    return {
      categories: categories.map((c) => ({ id: c.id, name: c.name, vacation: c.isVacation })),
      absences: absences.map((x) => ({ id: x.id, from: iso(x.dateFrom), to: iso(x.dateTo), category: x.category.name, status: x.status, note: x.note })),
      vacation,
    };
  });
}
