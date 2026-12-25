import { z } from "zod";
import { api, body, serial } from "@/lib/api";
import { requireAccess } from "@/lib/access";
import { answer } from "@/lib/replacement";
import { emitToBranch } from "@/lib/emit";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const a = await requireAccess(), { id } = await context.params;
    const { accept } = await body(request, z.object({ accept: z.boolean() }));
    const result = await serial((tx) => answer(tx, a, id, accept));
    emitToBranch(a.orgId, result.branchId, "booking:changed", result.affected);
    return { success: true };
  });
}
