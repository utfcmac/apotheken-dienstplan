/**
 * Zustellung ausserhalb der Anwendung: Push auf angemeldete Geraete und
 * optional E-Mail.
 *
 * Jede Nachricht liegt zuerst in der Datenbank. Ein Rundgang im Server stellt
 * neue Eintraege zu - so geht nichts verloren, wenn eine Transaktion
 * zurueckrollt oder der Server neu startet. Nach aussen gehen nur Betreff und
 * ein kurzer Text ohne Gesundheits- oder private Angaben.
 */
import nodemailer, { type Transporter } from "nodemailer";
import { generateVAPIDKeys, sendNotification } from "web-push";
import { activeSince } from "./app-session";
import { db } from "./db";
import { emitToUsers } from "./emit";
import { sendToPhone, type PhoneTarget } from "./firebase";
import { sprungziel } from "./sprungziele";

/** Nur Zustelldienste der Browser - der Server ruft sonst beliebige Adressen auf. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];
export function isPushEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.port && !url.username && PUSH_HOSTS.some((h) => h.test(url.hostname));
  } catch { return false; }
}

/** Aeltere Nachrichten nicht mehr nachreichen, z. B. nach laengerem Stillstand. */
const MAX_AGE_MS = 6 * 60 * 60_000;
const contact = () => (process.env.APP_URL?.startsWith("https://") ? process.env.APP_URL : "mailto:admin@localhost.invalid");

type Keys = { publicKey: string; privateKey: string };
let keys: Promise<Keys> | null = null;
/** Schluesselpaar fuer Push: einmal erzeugt, danach aus der Datenbank. */
export function vapidKeys(): Promise<Keys> {
  keys ??= (async () => {
    const stored = await db.serverSetting.findUnique({ where: { key: "vapid" } });
    if (stored) return JSON.parse(stored.value) as Keys;
    await db.serverSetting.createMany({ data: { key: "vapid", value: JSON.stringify(generateVAPIDKeys()) }, skipDuplicates: true });
    return JSON.parse((await db.serverSetting.findUniqueOrThrow({ where: { key: "vapid" } })).value) as Keys;
  })().catch((error) => { keys = null; throw error; });
  return keys;
}

let mailer: Transporter | null = null;
export const mailEnabled = () => !!process.env.SMTP_URL && !!process.env.MAIL_FROM;
function mail(): Transporter {
  mailer ??= nodemailer.createTransport(process.env.SMTP_URL!);
  return mailer;
}

export type Notice = { title: string; text: string; link: string };
/** Was nach aussen geht. Persoenliche Nachrichten erscheinen ohne Betreff und Inhalt. */
export function noticeFor(m: { id: string; subject: string; teaser: string | null; link: string | null }): Notice {
  const link = m.link ?? sprungziel.nachricht(m.id);
  return m.teaser === null
    ? { title: "Neue Nachricht", text: "Du hast eine neue Nachricht im Dienstplan.", link }
    : { title: m.subject, text: m.teaser, link };
}

type Device = { id: string; endpoint: string; p256dh: string; auth: string };
async function push(device: Device, notice: Notice): Promise<boolean> {
  try {
    const vapidDetails = { subject: contact(), ...(await vapidKeys()) };
    await sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, JSON.stringify(notice), { vapidDetails, TTL: 6 * 3600, urgency: "high", timeout: 10_000 });
    return true;
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    // Abgemeldet oder App entfernt: Geraet vergessen.
    if (status === 404 || status === 410) await db.pushDevice.deleteMany({ where: { id: device.id } });
    else console.error("Push nicht zugestellt", status ?? (error as Error).message);
    return false;
  }
}

/** Handys, deren Anmeldung in der App noch gilt. */
const phoneSelect = { where: { pushToken: { not: null } }, select: { id: true, pushToken: true, pushKey: true, sessionVersion: true, lastUsedAt: true } } as const;
type Phone = { id: string; pushToken: string | null; pushKey: string | null; sessionVersion: number; lastUsedAt: Date };
const reachable = (phones: Phone[], sessionVersion: number): PhoneTarget[] =>
  phones.flatMap((p) => (p.pushToken && p.pushKey && p.sessionVersion === sessionVersion && p.lastUsedAt >= activeSince() ? [{ id: p.id, pushToken: p.pushToken, pushKey: p.pushKey }] : []));

/** Testnachricht an die eigenen Geraete; liefert die Zahl der erreichten und die Kennungen der Handys darunter. */
export async function pushTo(userId: string, notice: Notice): Promise<{ reached: number; phones: string[] }> {
  const { sessionVersion, pushDevices, appSessions } = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { sessionVersion: true, pushDevices: true, appSessions: phoneSelect } });
  const phones: string[] = [];
  const sent = await Promise.all([...pushDevices.map((d) => push(d, notice)), ...reachable(appSessions, sessionVersion).map(async (p) => { const ok = await sendToPhone(p, notice); if (ok) phones.push(p.id); return ok; })]);
  return { reached: sent.filter(Boolean).length, phones };
}

async function sendMail(to: { email: string; firstName: string }, notice: Notice) {
  const url = new URL(notice.link, process.env.APP_URL || "http://localhost:3000").toString();
  try {
    await mail().sendMail({
      from: process.env.MAIL_FROM, to: to.email, subject: notice.title.replace(/[\r\n]+/g, " "),
      text: `Hallo ${to.firstName},\n\n${notice.text}\n\nIm Dienstplan ansehen: ${url}\n\nE-Mails kannst du im Dienstplan unter „Benachrichtigungen“ abschalten.`,
    });
  } catch (error) { console.error("E-Mail nicht zugestellt", (error as Error).message); }
}

let running = false;
/** Ein Rundgang: neue Nachrichten beanspruchen und zustellen. */
export async function deliverPending(): Promise<number> {
  if (running) return 0;
  running = true;
  try {
    const rows = await db.messageRecipient.findMany({
      where: { deliveredAt: null },
      take: 200,
      orderBy: { message: { createdAt: "asc" } },
      include: {
        message: { select: { id: true, subject: true, teaser: true, link: true, createdAt: true, organizationId: true } },
        user: { select: { id: true, email: true, firstName: true, notifyPush: true, notifyEmail: true, pushDevices: true, sessionVersion: true, appSessions: phoneSelect, memberships: { where: { isActive: true, isActivated: true }, select: { organizationId: true } } } },
      },
    });
    if (!rows.length) return 0;
    // Erst abhaken, dann senden: lieber einmal zu wenig als doppelt.
    await db.messageRecipient.updateMany({ where: { deliveredAt: null, OR: rows.map((r) => ({ messageId: r.messageId, userId: r.userId })) }, data: { deliveredAt: new Date() } });
    // Offene Seiten: Zaehler, Posteingang und das, worum es in der Nachricht geht.
    emitToUsers([...new Set(rows.map((r) => r.userId))], "message:new");
    const jobs = rows.flatMap((r) => {
      const active = r.user.memberships.some((m) => m.organizationId === r.message.organizationId);
      if (!active || r.isRead || r.removedAt || Date.now() - r.message.createdAt.getTime() > MAX_AGE_MS) return [];
      const notice = noticeFor(r.message);
      return [
        ...(r.user.notifyPush ? [...r.user.pushDevices.map((d) => () => push(d, notice)), ...reachable(r.user.appSessions, r.user.sessionVersion).map((p) => () => sendToPhone(p, notice))] : []),
        ...(r.user.notifyEmail && mailEnabled() ? [() => sendMail(r.user, notice)] : []),
      ];
    });
    for (let i = 0; i < jobs.length; i += 10) await Promise.all(jobs.slice(i, i + 10).map((job) => job()));
    return jobs.length;
  } finally { running = false; }
}
