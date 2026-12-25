import { z } from "zod";
import bcrypt from "bcryptjs";
import { api, body, serial, ApiError } from "@/lib/api";
import { refreshRealtime } from "@/lib/emit";
import { passwordSchema } from "@/lib/security-shared";

/** Passwort ueber einen Einladungs- oder Ruecksetzlink festlegen. Der Link gilt genau einmal. */
export async function POST(request: Request) {
  return api(async () => {
    const data = await body(request, z.object({ token: z.string({ error: "Der Link ist ungültig oder abgelaufen." }).uuid("Der Link ist ungültig oder abgelaufen."), password: passwordSchema }));
    const hash = await bcrypt.hash(data.password, 12);
    const userId = await serial(async (tx) => {
      const m = await tx.organizationMember.findFirst({ where: { activationToken: data.token, activationExpiresAt: { gt: new Date() }, isActive: true } });
      if (!m) throw new ApiError("Der Link ist ungültig oder abgelaufen.", 400);
      // Eine Einladung darf das Passwort eines anderswo schon aktiven Kontos nicht aendern.
      if (!m.isActivated && await tx.organizationMember.count({ where: { userId: m.userId, isActivated: true } })) throw new ApiError("Dieses Benutzerkonto ist bereits aktiviert. Bitte die Administration kontaktieren.", 409);
      await tx.user.update({ where: { id: m.userId }, data: { passwordHash: hash, sessionVersion: { increment: 1 } } });
      await tx.organizationMember.update({ where: { id: m.id }, data: { isActivated: true, activationToken: null, activationExpiresAt: null } });
      return m.userId;
    });
    await refreshRealtime([userId]);
    return { success: true };
  });
}
