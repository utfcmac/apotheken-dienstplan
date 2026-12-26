import { z } from "zod";
import { endAllAccess } from "@/lib/access-end";
import { api, body, requireMember } from "@/lib/api";
import { db } from "@/lib/db";
import { refreshRealtime } from "@/lib/emit";
import { confirmPassword } from "@/lib/login";
import { hashPassword } from "@/lib/password";
import { passwordSchema } from "@/lib/security-shared";

/** Eigenes Passwort aendern. Alle Anmeldungen, auch diese, enden damit, ebenso Kalender-Link und Benachrichtigungen. */
export async function POST(request: Request) {
  return api(async () => {
    const { user } = await requireMember();
    const data = await body(request, z.object({ current: z.string().min(1).max(128), next: passwordSchema }));
    await confirmPassword(user, data.current);
    const passwordHash = await hashPassword(data.next);
    await db.$transaction(async (tx) => {
      await endAllAccess(tx, user.id, { passwordHash });
      // Ein noch offener Ruecksetzlink soll das neue Passwort nicht wieder aendern koennen.
      await tx.organizationMember.updateMany({ where: { userId: user.id, isActivated: true }, data: { activationToken: null, activationExpiresAt: null } });
    });
    await refreshRealtime([user.id]);
    return { success: true };
  });
}
