import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { isLoginValid } from "@/lib/access-end";
import { appUser, bearerToken } from "@/lib/app-session";

export async function getCurrentMember() {
  // Die App weist sich mit ihrem Schluessel aus. Liegt einer vor, zaehlt nur er.
  const token = bearerToken((await headers()).get("authorization"));
  const browser = token === null ? (await auth())?.user : undefined;
  const who = token !== null ? await appUser(token) : browser;
  if (!who?.id || (browser && !await isLoginValid(browser.loginId))) return null;

  return db.organizationMember.findFirst({
    where: { userId: who.id, user: { sessionVersion: who.sessionVersion }, isActive: true, isActivated: true, organization: { deletedAt: null } },
    orderBy: { joinedAt: "asc" },
    include: { organization: true, user: true },
  });
}

/** Kennung der Anmeldung dieses Handys; null im Browser. */
export async function ownPhone(): Promise<string | null> {
  return (await appUser(bearerToken((await headers()).get("authorization")) ?? ""))?.appSessionId ?? null;
}

export function isAdminOrAbove(role: string) {
  return role === "OWNER" || role === "ADMIN";
}

export function isManagerOrAbove(role: string) {
  return role === "OWNER" || role === "ADMIN" || role === "MANAGER";
}
