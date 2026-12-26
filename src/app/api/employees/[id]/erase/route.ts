import { z } from "zod";
import { api, body, serial } from "@/lib/api";
import { db } from "@/lib/db";
import { requireAccess } from "@/lib/access";
import { emitChange, emitToBranch, refreshRealtime } from "@/lib/emit";
import { eraseAccount, erasePreview } from "@/lib/erase";

type Context = { params: Promise<{ id: string }> };

// GET /api/employees/[id]/erase - was die Rueckfrage vor dem Loeschen zeigt
export async function GET(_request: Request, context: Context) {
  return api(async () => erasePreview(db, await requireAccess(), (await context.params).id));
}

// DELETE /api/employees/[id]/erase - deaktiviertes Konto endgueltig loeschen
export async function DELETE(request: Request, context: Context) {
  return api(async () => {
    const a = await requireAccess(), { id } = await context.params;
    await body(request, z.strictObject({ confirm: z.literal(true) }));
    const { userId } = await serial((tx) => eraseAccount(tx, a, id));
    await refreshRealtime([userId]);
    // Der Name kann in jedem Plan stehen.
    for (const branch of await db.branch.findMany({ where: { organizationId: a.orgId }, select: { id: true } })) emitToBranch(a.orgId, branch.id, "booking:changed");
    emitChange(a.orgId);
    return { success: true };
  });
}
