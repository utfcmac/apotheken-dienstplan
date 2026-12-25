import { api } from "@/lib/api";
import { requireAccess } from "@/lib/access";
import { standortBesetzung } from "@/lib/besetzung-laden";

/** GET /api/branches/[id]/staffing?von=JJJJ-MM-TT&bis=JJJJ-MM-TT - wer wann vor Ort ist, nur fuer die Planung. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const a = await requireAccess();
    const q = new URL(request.url).searchParams;
    return standortBesetzung(a, (await context.params).id, q.get("von") ?? "", q.get("bis") ?? "");
  });
}
