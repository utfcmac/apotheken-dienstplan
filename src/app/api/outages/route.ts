import { api } from "@/lib/api";
import { requireAccess } from "@/lib/access";
import { outages } from "@/lib/replacement";

export async function GET() {
  return api(async () => ({ outages: await outages(await requireAccess()) }));
}
