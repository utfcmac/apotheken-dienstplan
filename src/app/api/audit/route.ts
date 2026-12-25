import { api } from "@/lib/api";
import { requireAccess, requireAdmin } from "@/lib/access";
import { db } from "@/lib/db";

/** Protokoll der letzten Aenderungen an Konten, Rollen und Rechten. */
export async function GET() {
  return api(async () => {
    const a = await requireAccess();
    requireAdmin(a);
    return { entries: await db.auditEntry.findMany({ where: { organizationId: a.orgId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 200, select: { id: true, actor: true, subject: true, action: true, createdAt: true } }) };
  });
}
