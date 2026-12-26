import { z } from "zod";
import { emitChange } from "@/lib/emit";
import { api, body, requireMember, serial, ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { berlinDate, berlinTime } from "@/lib/berlin";
import { branchForTime, clockEnd, correctionTeaser, requireFreeNow } from "@/lib/time-service";
export async function GET() {
  return api(async () => { const m = await requireMember(); return { running: await db.timeRecord.findFirst({ where: { organizationId: m.organizationId, userId: m.userId, type: "WATCH", timeTo: null }, include: { category: true } }) }; });
}
export async function POST(request: Request) {
  return api(async () => {
    const m = await requireMember();
    const data = await body(request, z.object({ action: z.enum(["START", "PAUSE", "RESUME", "STOP"]), categoryId: z.string().optional(), comment: z.string().max(1000).optional() }));
    const result = await serial(async tx => {
      if (data.categoryId && !await tx.timeCategory.findFirst({ where: { id: data.categoryId, organizationId: m.organizationId, enabled: true } })) throw new ApiError("Kategorie nicht gefunden.");
      const where = { organizationId: m.organizationId, userId: m.userId, type: "WATCH" as const, timeTo: null };
      const running = await tx.timeRecord.findFirst({ where });
      const now = new Date();
      if (data.action === "START") {
        if (running) throw new ApiError("Die Zeiterfassung läuft bereits.", 409);
        await requireFreeNow(tx, m.organizationId, m.userId, now);
        return { record: await tx.timeRecord.create({ data: { organizationId: m.organizationId, userId: m.userId, type: "WATCH", date: new Date(berlinDate(now)), timeFrom: berlinTime(now), startedAt: now, categoryId: data.categoryId, comment: data.comment } }) };
      }
      if (!running) throw new ApiError("Keine laufende Zeiterfassung gefunden.", 404);
      if (data.action === "PAUSE") {
        if (running.pauseStartedAt) throw new ApiError("Die Pause läuft bereits.", 409);
        return { record: await tx.timeRecord.update({ where: { id: running.id }, data: { pauseStartedAt: now } }) };
      }
      if (data.action === "RESUME") {
        if (!running.pauseStartedAt) throw new ApiError("Es läuft keine Pause.", 409);
        return { record: await tx.timeRecord.update({ where: { id: running.id }, data: { breakSeconds: running.breakSeconds + Math.max(0, Math.round((now.getTime() - running.pauseStartedAt.getTime()) / 1000)), pauseStartedAt: null } }) };
      }
      const { endedAt, breakSeconds, shortened } = await clockEnd(tx, running, now), timeTo = berlinTime(endedAt);
      // Beim Beenden steht der Zeitraum fest: Standort nach der Zuordnungsregel.
      const branchId = await branchForTime(tx, m.organizationId, m.userId, { date: running.date.toISOString().slice(0, 10), timeFrom: running.timeFrom, timeTo });
      const record = await tx.timeRecord.update({ where: { id: running.id }, data: { breakSeconds, pauseStartedAt: null, endedAt, timeTo, branchId, categoryId: data.categoryId || running.categoryId, comment: data.comment ?? running.comment } });
      if (!shortened) return { record };
      const hint = `Die Stempeluhr lief zu lange oder in einen anderen Eintrag hinein. Gezählt wurde bis ${berlinDate(endedAt).split("-").reverse().join(".")}, ${timeTo} Uhr. Bitte prüfe die Zeit und beantrage eine Korrektur, falls sie nicht stimmt.`;
      // Auch als Nachricht, damit der Hinweis in der App erscheint; nicht unter "Gesendet".
      await tx.message.create({ data: { organizationId: m.organizationId, senderId: m.userId, senderDeleted: true, subject: "Arbeitszeit bitte prüfen", body: hint, teaser: correctionTeaser(running.date), link: "/time", recipients: { create: [{ userId: m.userId }] } } });
      return { record, hint };
    });
    emitChange(m.organizationId, [m.userId]);
    return result;
  });
}
