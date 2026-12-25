import { db } from "@/lib/db";
import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { regenerateHolidays } from "@/lib/holiday-calendar";
import { DEFAULT_ABSENCE_CATEGORIES } from "@/lib/defaults";
import { isRegistrationOpen, passwordSchema } from "@/lib/security";

const registerSchema = z.object({
  email: z.string().email(),
  password: passwordSchema,
  firstName: z.string().trim().min(1),
  lastName: z.string().trim().min(1),
  companyName: z.string().trim().min(1),
});

export async function POST(req: Request) {
  if (!(await isRegistrationOpen())) {
    return NextResponse.json(
      { error: "Registrierung ist deaktiviert. Bitte wende dich an deinen Administrator." },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Ungültige Anfrage." }, { status: 400 });
  }
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Ungültige Eingabe" },
      { status: 400 }
    );
  }

  const { password, firstName, lastName, companyName } = parsed.data;
  const email = parsed.data.email.toLowerCase();

  const existing = await db.user.findUnique({ where: { email } });
  if (existing) {
    return NextResponse.json(
      { error: "Email already exists" },
      { status: 409 }
    );
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const result = await db.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: { email, passwordHash, firstName, lastName },
    });

    const org = await tx.organization.create({
      data: {
        name: companyName,
        members: {
          create: {
            userId: user.id,
            role: "OWNER",
            isActive: true,
            isActivated: true,
          },
        },
        absenceCategories: { create: DEFAULT_ABSENCE_CATEGORIES },
        divisions: {
          create: {
            title: "Alle",
            description: "Standard-Arbeitsbereich",
            isSystem: true,
          },
        },
      },
    });

    return { user, org };
  });

  await regenerateHolidays(result.org.id, "DE", null);

  return NextResponse.json(
    { userId: result.user.id, orgId: result.org.id },
    { status: 201 }
  );
}
