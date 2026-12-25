import { z } from "zod";
import { api, body, requireMember } from "@/lib/api";
import { activeSince } from "@/lib/app-session";
import { db } from "@/lib/db";

/** Eigene Handys mit angemeldeter App. */
export async function GET() {
  return api(async () => {
    const { user } = await requireMember();
    return { phones: await db.appSession.findMany({ where: { userId: user.id, sessionVersion: user.sessionVersion, lastUsedAt: { gte: activeSince() } }, select: { id: true, label: true, createdAt: true, lastUsedAt: true }, orderBy: { lastUsedAt: "desc" } }) };
  });
}

export async function DELETE(request: Request) {
  return api(async () => {
    const { user } = await requireMember();
    const { id } = await body(request, z.object({ id: z.string() }));
    await db.appSession.deleteMany({ where: { id, userId: user.id } });
    return { success: true };
  });
}
