import { z } from "zod";
import { api, body, requireMember, ApiError } from "@/lib/api";
import { ownPhone } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { isPushEndpoint, mailEnabled, pushTo, vapidKeys } from "@/lib/delivery";

const MAX_DEVICES = 10;
/** An dieser Adresse erkennt die App die Probe und zeigt sie auch, wenn sie gerade offen ist. */
const PROBE = "/dashboard?probe=1";

export async function GET() {
  return api(async () => {
    const { user } = await requireMember();
    const [{ publicKey }, devices] = await Promise.all([vapidKeys(), db.pushDevice.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" }, select: { id: true, label: true, endpoint: true, createdAt: true } })]);
    return { push: user.notifyPush, email: user.notifyEmail, emailAvailable: mailEnabled(), publicKey, devices, calendar: !!user.calendarHash };
  });
}

export async function PATCH(request: Request) {
  return api(async () => {
    const { user } = await requireMember();
    const data = await body(request, z.object({ push: z.boolean().optional(), email: z.boolean().optional() }));
    await db.user.update({ where: { id: user.id }, data: { notifyPush: data.push, notifyEmail: data.email } });
    return { success: true };
  });
}

const key = z.string().regex(/^[A-Za-z0-9_-]+={0,2}$/).max(200);
/** Dieses Geraet anmelden, oder mit { test: true } eine Probe senden. */
export async function POST(request: Request) {
  return api(async () => {
    const { user } = await requireMember();
    const data = await body(request, z.union([
      z.object({ test: z.literal(true) }),
      z.object({ endpoint: z.string().max(1000), keys: z.object({ p256dh: key, auth: key }), label: z.string().max(100).default("") }),
    ]));
    if ("test" in data) {
      const own = await ownPhone(), { reached, phones } = await pushTo(user.id, { title: "Es klappt", text: "Benachrichtigungen vom Dienstplan kommen auf diesem Gerät an.", link: PROBE });
      // Die App will wissen, ob gerade ihr Handy dabei war, nicht irgendein Geraet der Person.
      return { reached, ...(own ? { thisPhone: phones.includes(own) } : {}) };
    }
    if (!isPushEndpoint(data.endpoint)) throw new ApiError("Dieser Browser wird für Benachrichtigungen nicht unterstützt.");
    const values = { userId: user.id, p256dh: data.keys.p256dh, auth: data.keys.auth, label: data.label };
    // Meldet sich auf demselben Geraet jemand anderes an, wechselt es die Person.
    await db.pushDevice.upsert({ where: { endpoint: data.endpoint }, create: { endpoint: data.endpoint, ...values }, update: values });
    const old = await db.pushDevice.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, skip: MAX_DEVICES, select: { id: true } });
    if (old.length) await db.pushDevice.deleteMany({ where: { id: { in: old.map((d) => d.id) } } });
    return { success: true };
  });
}

export async function DELETE(request: Request) {
  return api(async () => {
    const { user } = await requireMember();
    const data = await body(request, z.object({ id: z.string().optional(), endpoint: z.string().optional() }).refine((d) => d.id || d.endpoint, "Gerät fehlt."));
    await db.pushDevice.deleteMany({ where: { userId: user.id, id: data.id, endpoint: data.endpoint } });
    return { success: true };
  });
}
