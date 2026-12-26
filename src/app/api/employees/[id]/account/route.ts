import { z } from "zod";
import { api, body } from "@/lib/api";
import { db } from "@/lib/db";
import { emitChange } from "@/lib/emit";
import { berlinDate, validDate } from "@/lib/berlin";
import { requireAccess, type Access } from "@/lib/access";
import { staffMember } from "@/lib/staff";
import { absencesOf, accounts, balanceStartOf, contractAt, contractInclude, contractsOf, holidaySet, vacationDays } from "@/lib/balance";

type Context = { params: Promise<{ id: string }> };

async function load(a: Access, id: string, year: number) {
  const m = await db.organizationMember.findUniqueOrThrow({ where: { id }, include: { ...contractInclude, vacationYears: { where: { year } } } });
  const contracts = contractsOf(m), today = berlinDate();
  const [holidays, absences, konten] = await Promise.all([
    holidaySet(a.orgId),
    absencesOf(a.orgId, [m.userId]),
    accounts(a.orgId, [m], today.slice(0, 8) + "01", today),
  ]);
  const away = absences.get(m.userId) ?? [], special = m.vacationYears[0], current = contractAt(contracts, today);
  const days = special?.days ?? m.vacationDays, carryOver = special?.carryOver ?? 0;
  const taken = vacationDays(contracts, away, holidays, year, true), requested = vacationDays(contracts, away, holidays, year, false);
  return {
    year,
    hours: { balanceMinutes: konten.get(m.userId)?.balance ?? null, until: konten.get(m.userId)?.until ?? null, start: balanceStartOf(m), startMinutes: m.balanceStartMinutes },
    vacation: days === null ? null : { days, carryOver, taken, requested, remaining: days + carryOver - taken },
    contract: { hoursPerWeek: current.hoursPerWeek, workDays: current.workDays },
    contracts: m.contracts.map((c) => ({ validFrom: c.validFrom.toISOString().slice(0, 10), hoursPerWeek: c.hoursPerWeek, workDays: c.workDays })),
  };
}

const yearOf = (request: Request) => z.coerce.number().int().min(2000).max(2100).parse(new URL(request.url).searchParams.get("year") ?? berlinDate().slice(0, 4));

/** Stunden- und Urlaubskonto: die Person selbst, Admins und Manager mit "Stammdaten bearbeiten". */
export async function GET(request: Request, context: Context) {
  return api(async () => {
    const a = await requireAccess();
    const target = await staffMember(a, (await context.params).id, "EDIT_PROFILE", true);
    return load(a, target.id, yearOf(request));
  });
}

const input = z.object({
  balanceStart: z.string().refine(validDate, "Ungültiges Datum.").optional(),
  balanceStartMinutes: z.number().int().min(-60000).max(60000).optional(),
  vacationDays: z.number().min(0).max(100).nullable().optional(),
  /** Abweichung fuer das angefragte Jahr */
  yearDays: z.number().min(0).max(100).nullable().optional(),
  carryOver: z.number().min(-100).max(100).optional(),
});

export async function PUT(request: Request, context: Context) {
  return api(async () => {
    const a = await requireAccess();
    // Bewusst ohne allowSelf: Das eigene Konto aendern nur Admins.
    const target = await staffMember(a, (await context.params).id, "EDIT_PROFILE");
    const year = yearOf(request), data = await body(request, input);
    await db.$transaction(async (tx) => {
      await tx.organizationMember.update({ where: { id: target.id }, data: { ...(data.balanceStart ? { balanceStart: new Date(data.balanceStart) } : {}), balanceStartMinutes: data.balanceStartMinutes, vacationDays: data.vacationDays } });
      if (data.yearDays !== undefined || data.carryOver !== undefined) {
        const values = { ...(data.yearDays !== undefined ? { days: data.yearDays } : {}), ...(data.carryOver !== undefined ? { carryOver: data.carryOver } : {}) };
        await tx.vacationYear.upsert({ where: { memberId_year: { memberId: target.id, year } }, create: { memberId: target.id, year, ...values }, update: values });
      }
    });
    emitChange(a.orgId, [target.userId]);
    return load(a, target.id, year);
  });
}
