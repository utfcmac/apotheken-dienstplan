import { api, ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { requireAccess, requireAdmin, requireManageAccount } from "@/lib/access";
import { linkHash } from "@/lib/access-end";
import { audit } from "@/lib/audit";

/**
 * Link zum Festlegen des Passworts: Einladung fuer neue Konten, sonst zum
 * Zuruecksetzen. Konten der Administration setzt nur der Inhaber zurueck.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const a = await requireAccess();
    requireAdmin(a);
    const { id } = await context.params;
    const target = await db.organizationMember.findFirst({ where: { id, organizationId: a.orgId, isActive: true }, include: { user: { select: { firstName: true, lastName: true } } } });
    if (!target) throw new ApiError("Konto ist nicht aktiv.", 409);
    if (target.isActivated) {
      if (target.userId === a.userId) throw new ApiError("Dein eigenes Passwort änderst du im Benutzermenü.", 409);
      requireManageAccount(a, target);
      if (await db.organizationMember.count({ where: { userId: target.userId } }) > 1) throw new ApiError("Dieses Konto gehört zu mehreren Betrieben und kann hier nicht zurückgesetzt werden.", 409);
    }
    const token = crypto.randomUUID(), hours = target.isActivated ? 24 : 7 * 24;
    await db.$transaction(async (tx) => {
      await tx.organizationMember.update({ where: { id }, data: { activationToken: linkHash(token), activationExpiresAt: new Date(Date.now() + hours * 3600000) } });
      await audit(tx, a, target.isActivated ? "Link zum Zurücksetzen des Passworts erstellt" : "Einladungslink erstellt", target.user);
    });
    return { url: new URL("/activate?token=" + token, process.env.APP_URL || new URL(request.url).origin).toString(), reset: target.isActivated };
  });
}
