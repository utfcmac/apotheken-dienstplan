import { api, ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { requireAccess, requireAdmin } from "@/lib/access";
import { isAdminRole } from "@/lib/access-shared";

/**
 * Link zum Festlegen des Passworts: Einladung fuer neue Konten, sonst zum
 * Zuruecksetzen. Konten der Administration setzt nur der Inhaber zurueck.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const a = await requireAccess();
    requireAdmin(a);
    const { id } = await context.params;
    const target = await db.organizationMember.findFirst({ where: { id, organizationId: a.orgId, isActive: true } });
    if (!target) throw new ApiError("Konto ist nicht aktiv.", 409);
    if (target.isActivated) {
      if (target.userId === a.userId) throw new ApiError("Dein eigenes Passwort änderst du im Benutzermenü.", 409);
      if (isAdminRole(target.role) && a.role !== "OWNER") throw new ApiError("Das Passwort der Administration setzt nur der Inhaber zurück.", 403);
      if (await db.organizationMember.count({ where: { userId: target.userId } }) > 1) throw new ApiError("Dieses Konto gehört zu mehreren Betrieben und kann hier nicht zurückgesetzt werden.", 409);
    }
    const token = crypto.randomUUID(), hours = target.isActivated ? 24 : 7 * 24;
    await db.organizationMember.update({ where: { id }, data: { activationToken: token, activationExpiresAt: new Date(Date.now() + hours * 3600000) } });
    return { url: new URL("/activate?token=" + token, process.env.APP_URL || new URL(request.url).origin).toString(), reset: target.isActivated };
  });
}
