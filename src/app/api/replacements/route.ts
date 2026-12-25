import { z } from "zod";
import { api, body, serial } from "@/lib/api";
import { requireAccess } from "@/lib/access";
import { askForAll, candidatesForAll } from "@/lib/replacement";
import { emitToBranch } from "@/lib/emit";

const ids = z.array(z.string().min(1).max(50)).min(1).max(100);

/** Ersatz fuer mehrere Schichten auf einmal: ?schichten=id,id */
export async function GET(request: Request) {
  return api(async () => {
    const a = await requireAccess();
    return candidatesForAll(a, ids.parse((new URL(request.url).searchParams.get("schichten") ?? "").split(",")));
  });
}

/** Fragt jede Person fuer alle ausgewaehlten Schichten, die sie uebernehmen kann; mit away auch, wenn sie eigentlich nicht da ist. */
export async function POST(request: Request) {
  return api(async () => {
    const a = await requireAccess();
    const data = await body(request, z.object({ shiftIds: ids, userIds: ids, away: z.boolean().default(false) }));
    const result = await serial((tx) => askForAll(tx, a, data.shiftIds, data.userIds, data.away));
    for (const branchId of result.branchIds) emitToBranch(a.orgId, branchId, "booking:changed", result.people);
    return { people: result.people.length, shifts: result.shifts };
  });
}
