import { api, ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { assertCan, requireAccess } from "@/lib/access";
import { planIssues } from "@/lib/plan-checks";

/** Hinweise zu Besetzung und Arbeitszeit - nur fuer die Planung. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const a = await requireAccess();
    const plan = await db.schedule.findFirst({ where: { id: (await context.params).id, organizationId: a.orgId, deletedAt: null } });
    if (!plan) throw new ApiError("Nicht gefunden.", 404);
    assertCan(a, "VIEW_SCHEDULE", plan.branchId);
    if (!a.isAdmin && a.role !== "MANAGER") throw new ApiError("Keine Berechtigung.", 403);
    return { issues: await planIssues(db, a, plan) };
  });
}
