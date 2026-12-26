import { z } from "zod";
import { api, body, serial, ApiError } from "@/lib/api";
import { canSeeTime, requireAccess } from "@/lib/access";
import { emitChange } from "@/lib/emit";
import { timeChange, snapshot, correctionTeaser, timeReviewers, validatedTimeChange } from "@/lib/time-service";
import { notify } from "@/lib/planning";
import { sprungziel } from "@/lib/sprungziele";
import { requirePace } from "@/lib/login-throttle";

type Context = { params: Promise<{ id: string }> };

/** Korrektur beantragen: an eigener Buchung oder an einer, die man bearbeiten darf. */
export async function PATCH(request: Request, context: Context) {
  return api(async () => {
    const a = await requireAccess();
    const { id } = await context.params;
    const { reason, ...data } = await body(request, timeChange.extend({ reason: z.string().trim().min(5, "Bitte eine Begründung mit mindestens fünf Zeichen angeben.").max(1000) }));
    requirePace("antrag", a.userId);
    const result = await serial(async tx => {
      const record = await tx.timeRecord.findFirst({ where: { id, organizationId: a.orgId } });
      if (!record || !(record.userId === a.userId || canSeeTime(a, record, "edit"))) throw new ApiError("Zeitbuchung nicht gefunden.", 404);
      await validatedTimeChange(tx, a.orgId, record, data);
      if (await tx.timeCorrection.findFirst({ where: { recordId: id, status: "PENDING" } })) throw new ApiError("Für diese Buchung wartet bereits eine Korrektur auf Freigabe.", 409);
      const correction = await tx.timeCorrection.create({ data: { organizationId: a.orgId, recordId: id, requesterId: a.userId, reason, before: snapshot(record), proposed: data } });
      await notify(tx, a.orgId, a.userId, await timeReviewers(tx, a.orgId, record), "Zeitkorrektur zur Freigabe", reason, undefined, { teaser: correctionTeaser(record.date), link: sprungziel.korrektur(correction.id) });
      return { record, correction, pending: true };
    });
    emitChange(a.orgId, [result.record.userId]);
    return result;
  });
}

export async function DELETE() {
  return api(async () => { await requireAccess(); throw new ApiError("Zeitbuchungen bleiben nachvollziehbar erhalten. Bitte eine begründete Korrektur beantragen.", 409); });
}
