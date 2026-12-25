import { createHash, randomBytes } from "node:crypto";
import { api, requireMember } from "@/lib/api";
import { db } from "@/lib/db";

/** Neuer Kalender-Link; ein frueherer Link verliert damit seine Gueltigkeit. */
export async function POST(request: Request) {
  return api(async () => {
    const { user } = await requireMember();
    const token = randomBytes(32).toString("base64url");
    await db.user.update({ where: { id: user.id }, data: { calendarHash: createHash("sha256").update(token).digest("hex") } });
    return { url: new URL("/api/calendar/" + token + ".ics", process.env.APP_URL || new URL(request.url).origin).toString() };
  });
}

export async function DELETE() {
  return api(async () => {
    const { user } = await requireMember();
    await db.user.update({ where: { id: user.id }, data: { calendarHash: null } });
    return { success: true };
  });
}
