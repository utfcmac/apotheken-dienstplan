import { headers } from "next/headers";
import { z } from "zod";
import { api, ApiError, body, requireMember } from "@/lib/api";
import { appUser, bearerToken } from "@/lib/app-session";
import { db } from "@/lib/db";
import { firebaseClient } from "@/lib/firebase";

/** Nur fuer die App: Benachrichtigungen gehoeren zur Anmeldung genau dieses Handys. */
async function phone() {
  const { user } = await requireMember();
  const session = await appUser(bearerToken((await headers()).get("authorization")) ?? "");
  if (!session) throw new ApiError("Das geht nur in der App.", 403);
  return { id: session.appSessionId, user };
}

const registration = z.object({
  token: z.string().min(20).max(4096),
  key: z.string().refine((k) => /^[A-Za-z0-9+/]{43}=$/.test(k), "Ungültiger Schlüssel."),
  /** Ausdruecklich eingeschaltet (nicht nur eine erneuerte Adresse). */
  enable: z.boolean().default(false),
});
export async function PUT(request: Request) {
  return api(async () => {
    const { id, user } = await phone(), data = await body(request, registration);
    if (!firebaseClient()) throw new ApiError("Benachrichtigungen für die App sind auf diesem Server nicht eingerichtet.", 409);
    await db.$transaction([
      // Dasselbe Handy kann vorher mit einer anderen Person angemeldet gewesen sein.
      db.appSession.updateMany({ where: { pushToken: data.token, id: { not: id } }, data: { pushToken: null, pushKey: null } }),
      db.appSession.update({ where: { id }, data: { pushToken: data.token, pushKey: data.key } }),
      ...(data.enable ? [db.user.update({ where: { id: user.id }, data: { notifyPush: true } })] : []),
    ]);
    return { success: true };
  });
}

export async function DELETE() {
  return api(async () => {
    await db.appSession.update({ where: { id: (await phone()).id }, data: { pushToken: null, pushKey: null } });
    return { success: true };
  });
}
