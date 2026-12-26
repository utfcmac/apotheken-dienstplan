import { api, ApiError, body } from "@/lib/api";
import { db } from "@/lib/db";
import { requireAccess } from "@/lib/access";
import { contactSchema } from "@/lib/contacts";
import { contactOwner } from "@/lib/staff";
import { emitChange } from "@/lib/emit";

type Context = { params: Promise<{ id: string; contactId: string }> };

/** Aendert oder loescht genau diese Angabe dieser Person. */
async function change(context: Context, work: (where: { id: string; userId: string }) => Promise<{ count: number }>) {
  const a = await requireAccess(), { id, contactId } = await context.params, target = await contactOwner(a, id);
  if (!(await work({ id: contactId, userId: target.userId })).count) throw new ApiError("Diese Angabe gibt es nicht mehr.", 404);
  emitChange(a.orgId, [target.userId]);
  return { success: true };
}

export async function PATCH(request: Request, context: Context) {
  return api(() => change(context, async (where) => db.userContact.updateMany({ where, data: await body(request, contactSchema) })));
}

export async function DELETE(_request: Request, context: Context) {
  return api(() => change(context, (where) => db.userContact.deleteMany({ where })));
}
