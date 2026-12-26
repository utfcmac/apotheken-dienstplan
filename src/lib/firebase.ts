/**
 * Push an die Handy-App ueber Google Firebase (FCM, HTTP v1).
 *
 * Google sieht nur, dass ein Handy etwas bekommt. Titel und Text sind mit dem
 * Schluessel des Handys verschluesselt (AES-256-GCM) und werden erst dort
 * lesbar. Ohne Firebase-Angaben in der Umgebung ist dieser Weg abgeschaltet.
 */
import { createCipheriv, createSign, randomBytes } from "node:crypto";
import { db } from "./db";

type Account = { project_id: string; client_email: string; private_key: string; token_uri: string };
/** Oeffentliche Angaben, mit denen sich die App bei Firebase anmeldet. */
export type FirebaseClient = { projectId: string; appId: string; apiKey: string; senderId: string };
export type PhoneTarget = { id: string; pushToken: string; pushKey: string };

let config: { account: Account; client: FirebaseClient } | null | undefined;
function firebase() {
  if (config !== undefined) return config;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim(), appId = process.env.FIREBASE_APP_ID?.trim(), apiKey = process.env.FIREBASE_API_KEY?.trim();
  if (!raw && !appId && !apiKey) return (config = null);
  try {
    // Als JSON in einer Zeile oder base64-kodiert.
    const account = JSON.parse(raw!.startsWith("{") ? raw! : Buffer.from(raw!, "base64").toString("utf8")) as Account;
    const senderId = /^1:(\d+):android:[0-9a-f]+$/.exec(appId ?? "")?.[1];
    if (!senderId || !apiKey || !account.project_id || !account.client_email || !account.private_key || !account.token_uri) throw new Error();
    config = { account, client: { projectId: account.project_id, appId: appId!, apiKey, senderId } };
  } catch {
    // Bewusst ohne Einzelheiten: der Wert enthaelt einen geheimen Schluessel.
    console.error("Firebase ist unvollständig eingerichtet. Bitte FIREBASE_SERVICE_ACCOUNT, FIREBASE_APP_ID und FIREBASE_API_KEY prüfen. Die App bekommt bis dahin keine Benachrichtigungen.");
    config = null;
  }
  return config;
}
export const firebaseClient = (): FirebaseClient | null => firebase()?.client ?? null;

const url64 = (value: string | Buffer) => Buffer.from(value).toString("base64url");
let access: { token: string; until: number } | null = null;
async function accessToken(account: Account): Promise<string> {
  if (access && access.until > Date.now()) return access.token;
  const now = Math.floor(Date.now() / 1000);
  const claim = url64(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." + url64(JSON.stringify({ iss: account.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: account.token_uri, iat: now, exp: now + 3600 }));
  const assertion = claim + "." + createSign("RSA-SHA256").update(claim).sign(account.private_key, "base64url");
  const res = await fetch(account.token_uri, { method: "POST", body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }), signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error("Anmeldung bei Google abgelehnt (" + res.status + ")");
  const data = await res.json() as { access_token: string; expires_in: number };
  access = { token: data.access_token, until: Date.now() + (data.expires_in - 300) * 1000 };
  return access.token;
}

/** Aufbau: 12 Byte Startwert, verschluesselter Text, 16 Byte Pruefsumme; alles base64. */
export function seal(notice: { title: string; text: string; link: string }, key: string): string {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "base64"), iv);
  const short = (s: string, max: number) => (s.length > max ? s.slice(0, max - 1) + "…" : s);
  // Firebase nimmt hoechstens 4 KB je Nachricht an.
  const text = JSON.stringify({ title: short(notice.title, 150), text: short(notice.text, 600), link: notice.link });
  return Buffer.concat([iv, cipher.update(text, "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64");
}

const forget = (phone: PhoneTarget) => db.appSession.updateMany({ where: { id: phone.id, pushToken: phone.pushToken }, data: { pushToken: null, pushKey: null } });
export async function sendToPhone(phone: PhoneTarget, notice: { title: string; text: string; link: string }): Promise<boolean> {
  const active = firebase();
  if (!active) return false;
  try {
    const res = await fetch(`${process.env.FIREBASE_API_URL || "https://fcm.googleapis.com"}/v1/projects/${active.account.project_id}/messages:send`, {
      method: "POST", signal: AbortSignal.timeout(10_000),
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + await accessToken(active.account) },
      body: JSON.stringify({ message: { fid: phone.pushToken, data: { n: seal(notice, phone.pushKey) }, android: { priority: "HIGH", ttl: "21600s" } } }),
    });
    if (res.ok) {
      // Mehr ist hier nicht zu erfahren: ob das Handy sie bekommt, meldet Google nicht.
      console.log("Push an die App an Google übergeben");
      return true;
    }
    if (res.status === 401) access = null;
    const code = ((await res.json().catch(() => null)) as { error?: { details?: { errorCode?: string }[] } } | null)?.error?.details?.find((d) => d.errorCode)?.errorCode;
    // App entfernt oder Adresse aus einem anderen Firebase-Projekt: vergessen. Eine App, die es noch gibt, merkt das am fehlenden pushReady und meldet sich neu an.
    if (code === "UNREGISTERED" || code === "SENDER_ID_MISMATCH") {
      console.log("Google kennt ein Handy nicht mehr, seine Adresse ist gelöscht:", code);
      await forget(phone);
    } else console.error("Push an die App nicht zugestellt", res.status, code ?? "");
  } catch (error) { console.error("Push an die App nicht zugestellt", (error as Error).message); }
  return false;
}
