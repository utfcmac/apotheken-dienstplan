import { z } from "zod";
import { api, body, serial, ApiError } from "@/lib/api";
import { addressOf } from "@/lib/client-address";
import { DEFAULT_ABSENCE_CATEGORIES } from "@/lib/defaults";
import { regenerateHolidays } from "@/lib/holiday-calendar";
import { publicLimits, startAttempt } from "@/lib/login-throttle";
import { hashPassword } from "@/lib/password";
import { passwordSchema, registrationState } from "@/lib/security";
import { isSetupCode } from "@/lib/setup";

const registerSchema = z.object({
  email: z.string().max(254).email(),
  password: passwordSchema,
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  companyName: z.string().trim().min(1).max(200),
  setupCode: z.string().max(50).default(""),
});

/** Betrieb und Inhaberkonto anlegen. Der erste Betrieb braucht den Einrichtungscode aus dem Serverprotokoll. */
export async function POST(request: Request) {
  return api(async () => {
    const { open, needsCode } = await registrationState();
    if (!open) throw new ApiError("Registrierung ist deaktiviert. Bitte wende dich an deinen Administrator.", 403);
    if (!startAttempt(publicLimits("registrieren", addressOf(request)))) throw new ApiError("Zu viele Versuche. Bitte in 15 Minuten erneut versuchen.", 429);
    const data = await body(request, registerSchema);
    if (needsCode && !isSetupCode(data.setupCode)) throw new ApiError("Der Einrichtungscode stimmt nicht. Er steht im Protokoll des Servers.", 403);
    const email = data.email.toLowerCase(), passwordHash = await hashPassword(data.password);
    const { userId, orgId } = await serial(async (tx) => {
      // Zwei gleichzeitige Einrichtungen: nur eine darf gelten.
      const now = await registrationState(tx);
      if (!now.open || now.needsCode !== needsCode) throw new ApiError("Der Betrieb wurde inzwischen angelegt.", 409);
      if (await tx.user.findUnique({ where: { email }, select: { id: true } })) throw new ApiError("Diese E-Mail-Adresse wird bereits verwendet.", 409);
      const user = await tx.user.create({ data: { email, passwordHash, firstName: data.firstName, lastName: data.lastName } });
      const org = await tx.organization.create({
        data: {
          name: data.companyName,
          members: { create: { userId: user.id, role: "OWNER", isActive: true, isActivated: true } },
          absenceCategories: { create: DEFAULT_ABSENCE_CATEGORIES },
          divisions: { create: { title: "Alle", description: "Standard-Arbeitsbereich", isSystem: true } },
        },
      });
      return { userId: user.id, orgId: org.id };
    });
    await regenerateHolidays(orgId, "DE", null);
    return Response.json({ userId, orgId }, { status: 201 });
  });
}
