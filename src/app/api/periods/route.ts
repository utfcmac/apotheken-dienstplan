import { z } from "zod";
import { api, body, ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { requireAccess, requireAdmin } from "@/lib/access";
import { validDate } from "@/lib/berlin";
import { parsePeriods } from "@/lib/ics";

const date = z.string().refine(validDate, "Ungültiges Datum.");
const kind = z.enum(["SCHOOL_HOLIDAY", "BLOCKED"]);

export async function GET() {
  return api(async () => {
    const a = await requireAccess();
    const rows = await db.calendarPeriod.findMany({ where: { organizationId: a.orgId }, orderBy: { dateFrom: "asc" } });
    return { periods: rows.map((p) => ({ id: p.id, kind: p.kind, name: p.name, from: p.dateFrom.toISOString().slice(0, 10), to: p.dateTo.toISOString().slice(0, 10) })) };
  });
}

/** Einen Zeitraum anlegen oder Schulferien aus einer Kalenderdatei uebernehmen. */
export async function POST(request: Request) {
  return api(async () => {
    const a = await requireAccess();
    requireAdmin(a);
    const data = await body(request, z.union([
      z.object({ ics: z.string().min(1).max(500_000) }),
      z.object({ kind, name: z.string().trim().min(1, "Name fehlt.").max(100), from: date, to: date }).refine((d) => d.from <= d.to, "Enddatum liegt vor dem Beginn."),
    ]));
    const known = new Set((await db.calendarPeriod.findMany({ where: { organizationId: a.orgId } })).map((p) => p.kind + p.name + p.dateFrom.toISOString().slice(0, 10)));
    const wanted = "ics" in data ? parsePeriods(data.ics).slice(0, 200).map((p) => ({ kind: "SCHOOL_HOLIDAY" as const, ...p })) : [{ kind: data.kind, name: data.name, dateFrom: data.from, dateTo: data.to }];
    if (!wanted.length) throw new ApiError("In der Datei stehen keine Termine.");
    const fresh = wanted.filter((p) => !known.has(p.kind + p.name + p.dateFrom));
    await db.calendarPeriod.createMany({ data: fresh.map((p) => ({ organizationId: a.orgId, kind: p.kind, name: p.name, dateFrom: new Date(p.dateFrom), dateTo: new Date(p.dateTo) })) });
    return { created: fresh.length };
  });
}

export async function DELETE(request: Request) {
  return api(async () => {
    const a = await requireAccess();
    requireAdmin(a);
    const { id } = await body(request, z.object({ id: z.string() }));
    if (!(await db.calendarPeriod.deleteMany({ where: { id, organizationId: a.orgId } })).count) throw new ApiError("Nicht gefunden.", 404);
    return { success: true };
  });
}
