import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

/**
 * Selbstregistrierung ist nur fuer die Ersteinrichtung offen (noch keine
 * Organisation vorhanden) oder wenn ALLOW_REGISTRATION explizit "true" ist.
 * Mitarbeiter werden danach ausschliesslich von Admins angelegt.
 */
export async function registrationState(tx: Prisma.TransactionClient = db): Promise<{ open: boolean; needsCode: boolean }> {
  const first = await tx.organization.count() === 0;
  return { open: first || process.env.ALLOW_REGISTRATION === "true", needsCode: first };
}

export { PASSWORD_HINT, PASSWORD_MIN_LENGTH, passwordSchema } from "@/lib/security-shared";
