import { api } from "@/lib/api";
import { requireAccess } from "@/lib/access";
import { ownOffers } from "@/lib/replacement";

export async function GET() {
  return api(async () => ({ offers: await ownOffers(await requireAccess()) }));
}
