import { z } from "zod";
import bcrypt from "bcryptjs";
import { api, body, requireMember, ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { refreshRealtime } from "@/lib/emit";
import { clearLoginFailures, isLoginBlocked, recordLoginFailure } from "@/lib/login-throttle";
import { passwordSchema } from "@/lib/security-shared";

/** Eigenes Passwort aendern. Alle Anmeldungen, auch diese, enden damit. */
export async function POST(request: Request) {
  return api(async () => {
    const { user } = await requireMember();
    const data = await body(request, z.object({ current: z.string().min(1).max(128), next: passwordSchema }));
    const key = "passwort:" + user.id;
    if (isLoginBlocked(key)) throw new ApiError("Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.", 429);
    if (!user.passwordHash || !await bcrypt.compare(data.current, user.passwordHash)) {
      recordLoginFailure(key);
      throw new ApiError("Das aktuelle Passwort stimmt nicht.", 403);
    }
    clearLoginFailures(key);
    await db.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(data.next, 12), sessionVersion: { increment: 1 } } });
    await refreshRealtime([user.id]);
    return { success: true };
  });
}
