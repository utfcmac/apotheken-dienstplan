import { z } from "zod";
import { api, body, serial } from "@/lib/api";
import { requireAccess } from "@/lib/access";
import { ask, candidates, replaceNow } from "@/lib/replacement";
import { emitToBranch } from "@/lib/emit";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  return api(async () => candidates(await requireAccess(), (await context.params).id));
}

/** Personen fragen (ask) oder eine Person direkt einteilen (assign). */
export async function POST(request: Request, context: Context) {
  return api(async () => {
    const a = await requireAccess(), { id } = await context.params;
    const data = await body(request, z.discriminatedUnion("mode", [
      z.object({ mode: z.literal("ask"), userIds: z.array(z.string()).min(1).max(100) }),
      z.object({ mode: z.literal("assign"), userId: z.string() }),
    ]));
    const result = await serial((tx) => (data.mode === "ask" ? ask(tx, a, id, data.userIds) : replaceNow(tx, a, id, data.userId)));
    emitToBranch(a.orgId, result.branchId, "booking:changed", result.affected);
    return { count: data.mode === "ask" ? result.affected.length : 1 };
  });
}
