import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { endAllAccess, linkHash } from "@/lib/access-end";
import { api, body, serial, ApiError } from "@/lib/api";
import { addressOf } from "@/lib/client-address";
import { db } from "@/lib/db";
import { refreshRealtime } from "@/lib/emit";
import { publicLimits, startAttempt } from "@/lib/login-throttle";
import { hashPassword } from "@/lib/password";
import { passwordSchema } from "@/lib/security-shared";

/** Passwort ueber einen Einladungs- oder Ruecksetzlink festlegen. Der Link gilt genau einmal. */
export async function POST(request: Request) {
  return api(async () => {
    if (!startAttempt(publicLimits("aktivieren", addressOf(request)))) throw new ApiError("Zu viele Versuche. Bitte in 15 Minuten erneut versuchen.", 429);
    const data = await body(request, z.object({ token: z.string({ error: "Der Link ist ungültig oder abgelaufen." }).uuid("Der Link ist ungültig oder abgelaufen."), password: passwordSchema }));
    const invited = async (tx: Prisma.TransactionClient) => {
      const m = await tx.organizationMember.findFirst({ where: { activationToken: linkHash(data.token), activationExpiresAt: { gt: new Date() }, isActive: true } });
      if (!m) throw new ApiError("Der Link ist ungültig oder abgelaufen.", 400);
      return m;
    };
    // Erst der Link, dann das rechenintensive Passwort: Erfundene Links kosten so fast nichts.
    await invited(db);
    const hash = await hashPassword(data.password);
    const userId = await serial(async (tx) => {
      const m = await invited(tx);
      // Eine Einladung darf das Passwort eines anderswo schon aktiven Kontos nicht aendern.
      if (!m.isActivated && await tx.organizationMember.count({ where: { userId: m.userId, isActivated: true } })) throw new ApiError("Dieses Benutzerkonto ist bereits aktiviert. Bitte die Administration kontaktieren.", 409);
      await endAllAccess(tx, m.userId, { passwordHash: hash });
      await tx.organizationMember.update({ where: { id: m.id }, data: { isActivated: true, activationToken: null, activationExpiresAt: null } });
      return m.userId;
    });
    await refreshRealtime([userId]);
    return { success: true };
  });
}
