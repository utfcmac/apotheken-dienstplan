import { readJson } from "@/lib/api";
import { validationText } from "@/lib/validation";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { emitChange } from "@/lib/emit";
import { getCurrentMember, isAdminOrAbove } from "@/lib/auth-helpers";
import { SUPPORTED_COUNTRIES } from "@/lib/holidays";
import { regenerateHolidays } from "@/lib/holiday-calendar";
import { loadSchoolHolidays } from "@/lib/schulferien-laden";

// GET /api/settings — get all settings for the org
export async function GET() {
  const member = await getCurrentMember();
  if (!member) {
    return NextResponse.json({ error: "Bitte erneut anmelden." }, { status: 401 });
  }

  if (!isAdminOrAbove(member.role)) {
    return NextResponse.json({ error: "Das darf nur die Administration." }, { status: 403 });
  }

  const org = await db.organization.findUnique({
    where: { id: member.organizationId },
    include: {
      timeSettings: true,
      absenceCategories: {
        orderBy: { name: "asc" },
      },
      holidays: {
        orderBy: { date: "asc" },
      },
    },
  });

  if (!org) {
    return NextResponse.json({ error: "Organization not found" }, { status: 404 });
  }

  return NextResponse.json({
    organization: {
      id: org.id,
      name: org.name,
      address: org.address,
    },
    timeSettings: org.timeSettings ?? {
      balanceSource: "RECORDED",
    },
    absenceCategories: org.absenceCategories,
    holidays: org.holidays,
  });
}

// PATCH /api/settings — update settings
const updateSettingsSchema = z.object({
  // Organization fields
  name: z.string().trim().min(1).max(200).optional(),
  address: z.string().max(500).optional(),

  // Time settings
  timeSettings: z
    .object({
      balanceSource: z.enum(["RECORDED", "PLANNED"]).optional(),
    })
    .optional(),

  // Holiday location
  holidayCountry: z.enum(SUPPORTED_COUNTRIES).optional(),
  holidayState: z.string().max(4).optional(),
});

export async function PATCH(request: NextRequest) {
  const member = await getCurrentMember();
  if (!member) {
    return NextResponse.json({ error: "Bitte erneut anmelden." }, { status: 401 });
  }

  if (!isAdminOrAbove(member.role)) {
    return NextResponse.json({ error: "Das darf nur die Administration." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await readJson(request);
  } catch {
    return NextResponse.json({ error: "Ungültige Anfrage." }, { status: 400 });
  }

  const parsed = updateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: validationText(parsed.error), details: parsed.error.issues },
      { status: 400 }
    );
  }

  const data = parsed.data;

  // Update organization fields
  const orgUpdate: Record<string, unknown> = {};
  if (data.name !== undefined) orgUpdate.name = data.name;
  if (data.address !== undefined) orgUpdate.address = data.address;

  if (Object.keys(orgUpdate).length > 0) {
    await db.organization.update({
      where: { id: member.organizationId },
      data: orgUpdate,
    });
  }

  // Update time settings
  if (data.timeSettings) {
    const tsUpdate = data.timeSettings;

    if (Object.keys(tsUpdate).length > 0) {
      await db.timeSettings.upsert({
        where: { organizationId: member.organizationId },
        create: {
          organizationId: member.organizationId,
          ...tsUpdate,
        },
        update: tsUpdate,
      });
    }
  }

  // Feiertage: Land/Bundesland merken und den Kalender neu aufbauen.
  if (data.holidayCountry !== undefined || data.holidayState !== undefined) {
    const existing = await db.holiday.findFirst({
      where: { organizationId: member.organizationId },
      orderBy: { date: "desc" },
      select: { country: true, state: true },
    });

    const country = data.holidayCountry ?? existing?.country ?? "DE";
    // Beim Wechsel des Landes passt ein altes Bundesland nicht mehr.
    const state =
      data.holidayState !== undefined
        ? data.holidayState || null
        : data.holidayCountry !== undefined
          ? null
          : (existing?.state ?? null);

    await regenerateHolidays(member.organizationId, country, state);
    // Die Schulferien folgen dem Hauptland. Ein Ausfall des Dienstes haelt das Speichern nicht auf.
    await loadSchoolHolidays(member.organizationId).catch((error) => console.error("Schulferien konnten nicht geladen werden", error));
  }

  emitChange(member.organizationId);
  return NextResponse.json({ success: true });
}
