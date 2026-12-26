/** Pruefung von E-Mail und Passwort - fuer den Browser und die App dieselbe, samt Sperre. */
import { db } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import { hashPassword, passwordMatches } from "@/lib/password";
import { attemptSucceeded, loginLimits, passwordLimits, startAttempt } from "@/lib/login-throttle";

/** Vergleichswert fuer unbekannte Adressen: Die Antwort dauert dann genauso lang und verraet nicht, ob es das Konto gibt. */
let nobody: Promise<string> | undefined;

export async function verifyLogin(email: string, password: string, address: string) {
  const limits = loginLimits(email, address);
  // Nach zu vielen Fehlversuchen ist diese Adresse kurzzeitig gesperrt.
  if (!startAttempt(limits)) return null;
  const user = await db.user.findUnique({ where: { email: email.toLowerCase() }, include: { memberships: { where: { isActive: true, isActivated: true }, select: { id: true } } } });
  const matches = await passwordMatches(password, user?.passwordHash ?? await (nobody ??= hashPassword("niemand").catch((error) => { nobody = undefined; throw error; })));
  if (!user?.passwordHash || !user.memberships.length || !matches) return null;
  attemptSucceeded(limits);
  return user;
}

/** Heikle Aenderungen am eigenen Konto mit dem aktuellen Passwort bestaetigen. */
export async function confirmPassword(user: { id: string; passwordHash: string | null }, password: string) {
  const limits = passwordLimits(user.id);
  if (!startAttempt(limits)) throw new ApiError("Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.", 429);
  if (!user.passwordHash || !await passwordMatches(password, user.passwordHash)) throw new ApiError("Das aktuelle Passwort stimmt nicht.", 403);
  attemptSucceeded(limits);
}
