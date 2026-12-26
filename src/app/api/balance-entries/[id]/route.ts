import { z } from "zod";
import { api, body, serial, ApiError } from "@/lib/api";
import { canStaff, requireAccess } from "@/lib/access";
import { requirePlanCounts, signedDuration } from "@/lib/balance-entries";
import { emitChange } from "@/lib/emit";
import { notify } from "@/lib/planning";
import { sprungziel } from "@/lib/sprungziele";

type Context = { params: Promise<{ id: string }> };

/** Entscheiden: Admins und Manager mit "Stammdaten bearbeiten", Manager nie bei sich selbst. */
export async function PATCH(request: Request, context: Context) {
  return api(async () => {
    const a = await requireAccess(), { id } = await context.params;
    const { status } = await body(request, z.object({ status: z.enum(["APPROVED", "DECLINED"]) }));
    const userId = await serial(async (tx) => {
      const entry = await tx.balanceEntry.findFirst({ where: { id, organizationId: a.orgId } });
      if (!entry || (entry.userId !== a.userId && !canStaff(a, "EDIT_PROFILE", entry.userId))) throw new ApiError("Nicht gefunden.", 404);
      if (entry.userId === a.userId && !a.isAdmin) throw new ApiError("Eigene Stunden genehmigt jemand anderes.", 403);
      if (entry.status !== "PENDING") throw new ApiError("Darüber wurde schon entschieden.", 409);
      await requirePlanCounts(a.orgId, tx);
      await tx.balanceEntry.update({ where: { id }, data: { status, reviewedBy: a.userId, reviewedAt: new Date() } });
      await notify(tx, a.orgId, a.userId, [entry.userId], (entry.minutes > 0 ? "Überstunden " : "Minusstunden ") + (status === "APPROVED" ? "genehmigt" : "abgelehnt"), `${signedDuration(entry.minutes)} am ${entry.date.toISOString().slice(0, 10).split("-").reverse().join(".")}`, undefined, { link: sprungziel.eigeneStunden(id) });
      return entry.userId;
    });
    emitChange(a.orgId, [userId]);
    return { status };
  });
}

/** Eigene Meldung zurueckziehen, solange niemand entschieden hat. */
export async function DELETE(_request: Request, context: Context) {
  return api(async () => {
    const a = await requireAccess(), { id } = await context.params;
    await serial(async (tx) => {
      const entry = await tx.balanceEntry.findFirst({ where: { id, organizationId: a.orgId, userId: a.userId } });
      if (!entry) throw new ApiError("Nicht gefunden.", 404);
      if (entry.status !== "PENDING") throw new ApiError("Darüber wurde schon entschieden.", 409);
      await tx.balanceEntry.delete({ where: { id } });
    });
    emitChange(a.orgId, [a.userId]);
    return { deleted: true };
  });
}
