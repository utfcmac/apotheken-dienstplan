"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarPlus, Copy, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ErrorMessage, json } from "@/components/workforce/client";

type Settings = { push: boolean; email: boolean; emailAvailable: boolean; publicKey: string; devices: { id: string; label: string; endpoint: string; createdAt: string }[]; calendar: boolean };
const URL_PATH = "/api/me/notifications";
const send = (method: string, url: string, data?: unknown): RequestInit & { url: string } => ({ url, method, headers: { "Content-Type": "application/json" }, ...(data ? { body: JSON.stringify(data) } : {}) });
const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const deviceName = () => { const ua = navigator.userAgent; return (/iPhone|iPad/.exec(ua)?.[0] ?? (/Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "Gerät")) + " · " + (/Edg/.test(ua) ? "Edge" : /Firefox/.test(ua) ? "Firefox" : /Chrome/.test(ua) ? "Chrome" : "Safari"); };

export function NotificationsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["notifications"], queryFn: () => json<Settings>(URL_PATH), enabled: open });
  const [endpoint, setEndpoint] = useState<string | null>(null), [busy, setBusy] = useState(false), [link, setLink] = useState("");
  const supported = typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const needsInstall = typeof window !== "undefined" && /iPhone|iPad/.test(navigator.userAgent) && !window.matchMedia("(display-mode: standalone)").matches;
  useEffect(() => {
    if (open && supported) void navigator.serviceWorker.getRegistration("/").then((r) => r?.pushManager.getSubscription()).then((s) => setEndpoint(s?.endpoint ?? null));
  }, [open, supported]);
  const s = query.data, here = !!endpoint && !!s?.devices.some((d) => d.endpoint === endpoint);

  async function run(work: () => Promise<string | void>) {
    setBusy(true);
    try { const text = await work(); if (text) toast.success(text); await client.invalidateQueries({ queryKey: ["notifications"] }); } catch (error) { toast.error((error as Error).message); } finally { setBusy(false); }
  }
  const call = <T,>({ url, ...init }: RequestInit & { url: string }) => json<T>(url, init);
  const enable = () => run(async () => {
    if (await Notification.requestPermission() !== "granted") throw new Error("Benachrichtigungen sind im Browser blockiert. Bitte in den Browser-Einstellungen für diese Seite erlauben.");
    await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    const registration = await navigator.serviceWorker.ready;
    await (await registration.pushManager.getSubscription())?.unsubscribe();
    const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(s!.publicKey) });
    const { endpoint: address, keys } = subscription.toJSON();
    await call(send("POST", URL_PATH, { endpoint: address, keys, label: deviceName() }));
    setEndpoint(address ?? null);
    const { reached } = await call<{ reached: number }>(send("POST", URL_PATH, { test: true }));
    return reached ? "Eingeschaltet – eine Probenachricht ist unterwegs" : "Eingeschaltet";
  });
  const remove = (id: string, address: string) => run(async () => {
    await call(send("DELETE", URL_PATH, { id }));
    if (address === endpoint) { await (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.unsubscribe(); setEndpoint(null); }
    return "Gerät entfernt";
  });

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) setLink(""); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Benachrichtigungen und Kalender</DialogTitle><DialogDescription>Bei neuen oder geänderten Schichten, Anfragen zum Einspringen und Entscheidungen zu Anträgen.</DialogDescription></DialogHeader>
        <ErrorMessage error={query.error} />
        {query.isLoading && <p className="text-sm text-muted-foreground">Lädt …</p>}
        {s && (
          <div className="space-y-6 text-sm">
            <section className="space-y-3">
              <h3 className="font-semibold">Auf dem Handy oder Computer</h3>
              {needsInstall ? <p className="text-muted-foreground">Auf iPhone und iPad zuerst installieren: in Safari auf „Teilen“ und „Zum Home-Bildschirm“ tippen. Danach den Dienstplan über das neue Symbol öffnen und hier einschalten.</p>
                : !supported ? <p className="text-muted-foreground">Dieser Browser unterstützt keine Benachrichtigungen, oder die Seite läuft nicht über eine sichere Verbindung (https).</p>
                : !here && <Button disabled={busy} onClick={enable}>Auf diesem Gerät einschalten</Button>}
              {s.devices.length > 0 && (
                <>
                  <ul className="divide-y rounded-[var(--radius)] border">{s.devices.map((d) => <li key={d.id} className="flex items-center gap-2 px-3 py-2"><span className="flex-1">{d.label || "Gerät"}{d.endpoint === endpoint && <span className="text-muted-foreground"> (dieses Gerät)</span>}</span><Button size="icon-sm" variant="ghost" aria-label="Gerät entfernen" disabled={busy} onClick={() => remove(d.id, d.endpoint)}><Trash2 className="size-3.5" /></Button></li>)}</ul>
                  <label className="flex items-center justify-between gap-3">Benachrichtigungen auf diese Geräte senden<Switch checked={s.push} disabled={busy} onCheckedChange={(push) => run(async () => { await call(send("PATCH", URL_PATH, { push })); })} /></label>
                </>
              )}
              {s.emailAvailable && <label className="flex items-center justify-between gap-3">Zusätzlich per E-Mail<Switch checked={s.email} disabled={busy} onCheckedChange={(email) => run(async () => { await call(send("PATCH", URL_PATH, { email })); })} /></label>}
            </section>
            <section className="space-y-3">
              <h3 className="font-semibold">Schichten im eigenen Kalender</h3>
              <p className="text-muted-foreground">Der Link zeigt deine veröffentlichten Schichten in Google, Apple oder Outlook und aktualisiert sich von selbst. Wer ihn kennt, sieht deine Dienste – nicht weitergeben.</p>
              {link ? (
                <div className="space-y-2">
                  <div className="flex gap-2"><Input readOnly value={link} aria-label="Kalender-Link" onFocus={(e) => e.target.select()} /><Button variant="outline" size="icon" aria-label="Link kopieren" onClick={() => navigator.clipboard.writeText(link).then(() => toast.success("Link kopiert"))}><Copy className="size-4" /></Button></div>
                  <Button asChild variant="outline" size="sm"><a href={link.replace(/^https?:/, "webcal:")}><CalendarPlus className="size-3.5" />Im Kalender öffnen</a></Button>
                  <p className="text-muted-foreground">Der Link wird nur jetzt angezeigt.</p>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" disabled={busy} onClick={() => run(async () => { setLink((await call<{ url: string }>(send("POST", "/api/me/calendar"))).url); })}>{s.calendar ? "Neuen Link erstellen" : "Kalender-Link erstellen"}</Button>
                  {s.calendar && <Button variant="outline" disabled={busy} onClick={() => run(async () => { await call(send("DELETE", "/api/me/calendar")); return "Kalender-Link abgeschaltet"; })}>Link abschalten</Button>}
                </div>
              )}
              {s.calendar && !link && <p className="text-muted-foreground">Ein neuer Link macht den bisherigen ungültig.</p>}
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
