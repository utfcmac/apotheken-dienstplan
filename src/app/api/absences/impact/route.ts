import { z } from "zod";
import { api, ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { canStaff, requireAccess } from "@/lib/access";
import { addDate, validDate } from "@/lib/berlin";
import { absenceImpact } from "@/lib/absence-impact";

const date = z.string().refine(validDate, "Ungültiges Datum.");
export async function GET(request: Request) {
  return api(async () => {
    const a = await requireAccess();
    const q = z.object({ userId: z.string(), from: date, to: date, categoryId: z.string().optional(), excludeId: z.string().optional() }).parse(Object.fromEntries(new URL(request.url).searchParams));
    if (q.from > q.to) throw new ApiError("Enddatum liegt vor dem Beginn.");
    if (q.to > addDate(q.from, 400)) throw new ApiError("Der Zeitraum ist zu lang.");
    if (q.userId !== a.userId && !canStaff(a, "MANAGE_ABSENCES", q.userId)) throw new ApiError("Nicht gefunden.", 404);
    if (!await db.organizationMember.count({ where: { organizationId: a.orgId, userId: q.userId, isActive: true } })) throw new ApiError("Nicht gefunden.", 404);
    return absenceImpact(a, q.userId, q.from, q.to, q.categoryId, q.excludeId);
  });
}
