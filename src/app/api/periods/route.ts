import { z } from "zod";
import { api, body, ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { emitChange } from "@/lib/emit";
import { requireAccess, requireAdmin } from "@/lib/access";
import { validDate } from "@/lib/berlin";
import { parsePeriods } from "@/lib/ics";
import { landName } from "@/lib/schulferien";

const date = z.string().refine(validDate, "Ungültiges Datum.");
const kind = z.enum(["SCHOOL_HOLIDAY", "BLOCKED"]);
const region = z.string().refine((v) => !!landName(v), "Unbekanntes Bundesland.").nullish();

export async function GET() {
  return api(async () => {
    const a = await requireAccess();
    const rows = await db.calendarPeriod.findMany({ where: { organizationId: a.orgId }, orderBy: { dateFrom: "asc" } });
    return { periods: rows.map((p) => ({ id: p.id, kind: p.kind, name: p.name, region: p.region, automatic: p.automatic, from: p.dateFrom.toISOString().slice(0, 10), to: p.dateTo.toISOString().slice(0, 10) })) };
  });
}

/** Einen Zeitraum anlegen oder Schulferien aus einer Kalenderdatei uebernehmen. */
export async function POST(request: Request) {
  return api(async () => {
    const a = await requireAccess();
    requireAdmin(a);
    const data = await body(request, z.union([
      z.object({ ics: z.string().min(1).max(500_000), region }),
      z.object({ kind, name: z.string().trim().min(1, "Name fehlt.").max(100), from: date, to: date, region }).refine((d) => d.from <= d.to, "Enddatum liegt vor dem Beginn."),
    ]));
    const wanted = "ics" in data
      ? parsePeriods(data.ics).slice(0, 200).map((p) => ({ kind: "SCHOOL_HOLIDAY" as const, region: data.region ?? null, ...p }))
      : [{ kind: data.kind, region: data.kind === "SCHOOL_HOLIDAY" ? (data.region ?? null) : null, name: data.name, dateFrom: data.from, dateTo: data.to }];
    if (!wanted.length) throw new ApiError("In der Datei stehen keine Termine.");
    // Schon vorhanden: gleicher Name und Beginn, bei Ferien auch derselbe Zeitraum unter anderem Namen.
    const rows = (await db.calendarPeriod.findMany({ where: { organizationId: a.orgId } })).map((p) => ({ ...p, dateFrom: p.dateFrom.toISOString().slice(0, 10), dateTo: p.dateTo.toISOString().slice(0, 10) }));
    const fresh = wanted.filter((p) => !rows.some((r) => r.kind === p.kind && r.region === p.region && r.dateFrom === p.dateFrom && (r.name === p.name || (p.kind === "SCHOOL_HOLIDAY" && r.dateTo === p.dateTo))));
    await db.calendarPeriod.createMany({ data: fresh.map((p) => ({ organizationId: a.orgId, kind: p.kind, region: p.region, name: p.name, dateFrom: new Date(p.dateFrom), dateTo: new Date(p.dateTo) })) });
    emitChange(a.orgId);
    return { created: fresh.length };
  });
}

export async function DELETE(request: Request) {
  return api(async () => {
    const a = await requireAccess();
    requireAdmin(a);
    const { ids } = await body(request, z.union([z.object({ id: z.string() }).transform((d) => ({ ids: [d.id] })), z.object({ ids: z.array(z.string()).min(1).max(500) })]));
    const { count } = await db.calendarPeriod.deleteMany({ where: { id: { in: ids }, organizationId: a.orgId, automatic: false } });
    if (!count) throw new ApiError("Nicht gefunden.", 404);
    emitChange(a.orgId);
    return { deleted: count };
  });
}
