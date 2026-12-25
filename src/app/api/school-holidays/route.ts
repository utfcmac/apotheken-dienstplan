import { z } from "zod";
import { api, body, ApiError } from "@/lib/api";
import { requireAccess, requireAdmin } from "@/lib/access";
import { db } from "@/lib/db";
import { landName, MAX_WEITERE } from "@/lib/schulferien";
import { loadSchoolHolidays, mainState } from "@/lib/schulferien-laden";

async function admin() {
  const a = await requireAccess();
  requireAdmin(a);
  return a.orgId;
}

/** Auswahl der Bundeslaender und Stand der geladenen Termine. */
export async function GET() {
  return api(async () => {
    const orgId = await admin();
    const [main, org] = await Promise.all([mainState(orgId), db.organization.findUniqueOrThrow({ where: { id: orgId } })]);
    return { main, states: org.schoolStates.filter((s) => s !== main), auto: org.schoolAutoLoad, loadedAt: org.schoolLoadedAt, failedAt: org.schoolFailedAt };
  });
}

/** Auswahl speichern und die Termine gleich laden. */
export async function PUT(request: Request) {
  return api(async () => {
    const orgId = await admin();
    const data = await body(request, z.object({
      states: z.array(z.string().refine((s) => !!landName(s), "Unbekanntes Bundesland.")).transform((s) => [...new Set(s)]).refine((s) => s.length <= MAX_WEITERE, `Höchstens ${MAX_WEITERE} weitere Bundesländer.`),
      auto: z.boolean(),
    }));
    const keep = [...data.states, await mainState(orgId)].filter((s) => s !== null);
    await db.$transaction([
      db.organization.update({ where: { id: orgId }, data: { schoolStates: data.states, schoolAutoLoad: data.auto } }),
      db.calendarPeriod.deleteMany({ where: { organizationId: orgId, automatic: true, region: { notIn: keep } } }),
    ]);
    return { failed: (await loadSchoolHolidays(orgId)) ?? [] };
  });
}

/** Jetzt laden. */
export async function POST() {
  return api(async () => {
    const failed = await loadSchoolHolidays(await admin());
    if (!failed) throw new ApiError("Es ist kein Bundesland gewählt oder das automatische Laden ist ausgeschaltet.");
    return { failed };
  });
}
