/** Pruefung von E-Mail und Passwort - fuer den Browser und die App dieselbe, samt Sperre. */
import bcrypt from "bcryptjs";
import { db } from "@/lib/db";
import { clearLoginFailures, isLoginBlocked, recordLoginFailure } from "@/lib/login-throttle";

export async function verifyLogin(address: string, password: string) {
  const email = address.toLowerCase();
  // Nach zu vielen Fehlversuchen ist diese Adresse kurzzeitig gesperrt.
  if (isLoginBlocked(email)) return null;
  const user = await db.user.findUnique({ where: { email }, include: { memberships: { where: { isActive: true, isActivated: true }, select: { id: true } } } });
  if (!user?.passwordHash || !user.memberships.length || !await bcrypt.compare(password, user.passwordHash)) {
    recordLoginFailure(email);
    return null;
  }
  clearLoginFailures(email);
  return user;
}
