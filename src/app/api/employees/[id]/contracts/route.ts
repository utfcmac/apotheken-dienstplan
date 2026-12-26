import { z } from "zod";
import { api, body, serial } from "@/lib/api";
import { emitChange } from "@/lib/emit";
import { berlinDate, validDate } from "@/lib/berlin";
import { requireAccess } from "@/lib/access";
import { staffMember } from "@/lib/staff";
import { contractAt, contractInclude, contractsOf } from "@/lib/balance";

const input = z.object({
  validFrom: z.string().refine(validDate, "Ungültiges Datum."),
  hoursPerWeek: z.number().min(0).max(80),
  workDays: z.array(z.number().int().min(1).max(7)).min(1, "Mindestens einen Arbeitstag wählen.").max(7).transform((d) => [...new Set(d)].sort()),
});

/** Neue Vertragszeit ab einem Stichtag; davor bleibt alles, wie es war. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return api(async () => {
    const a = await requireAccess();
    const target = await staffMember(a, (await context.params).id, "EDIT_PROFILE");
    const data = await body(request, input), validFrom = new Date(data.validFrom);
    await serial(async (tx) => {
      const terms = { hoursPerWeek: data.hoursPerWeek, workDays: data.workDays };
      if (!await tx.contractPeriod.count({ where: { memberId: target.id } })) await tx.contractPeriod.create({ data: { memberId: target.id, validFrom: new Date("1970-01-01"), hoursPerWeek: target.targetHoursPerWeek, workDays: target.workDays } });
      await tx.contractPeriod.upsert({ where: { memberId_validFrom: { memberId: target.id, validFrom } }, create: { memberId: target.id, validFrom, ...terms }, update: terms });
      const m = await tx.organizationMember.findUniqueOrThrow({ where: { id: target.id }, include: contractInclude });
      const now = contractAt(contractsOf(m), berlinDate());
      await tx.organizationMember.update({ where: { id: target.id }, data: { targetHoursPerWeek: now.hoursPerWeek, workDays: now.workDays } });
    });
    emitChange(a.orgId, [target.userId]);
    return { success: true };
  });
}
