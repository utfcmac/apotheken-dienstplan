import { api, ApiError, body, serial } from "@/lib/api";
import { requireAccess } from "@/lib/access";
import { contactSchema, MAX_CONTACTS } from "@/lib/contacts";
import { contactOwner, contactSelect } from "@/lib/staff";
import { emitChange } from "@/lib/emit";

type Context = { params: Promise<{ id: string }> };

// POST /api/employees/[id]/contacts - weitere Kontaktangabe; gelesen wird sie mit dem Profil
export async function POST(request: Request, context: Context) {
  return api(async () => {
    const a = await requireAccess(), target = await contactOwner(a, (await context.params).id);
    const data = await body(request, contactSchema);
    const contact = await serial(async (tx) => {
      if (await tx.userContact.count({ where: { userId: target.userId } }) >= MAX_CONTACTS) throw new ApiError(`Mehr als ${MAX_CONTACTS} weitere Angaben sind nicht möglich.`, 409);
      return tx.userContact.create({ data: { ...data, userId: target.userId }, select: contactSelect });
    });
    emitChange(a.orgId, [target.userId]);
    return Response.json(contact, { status: 201 });
  });
}
