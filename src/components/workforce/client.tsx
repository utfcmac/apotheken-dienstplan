"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
/** Anfrage an die API. Jeder Fehlschlag kommt als deutscher Satz an, auch ohne Netz oder nach dem Abmelden. */
export async function json<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try { res = await fetch(url, init); } catch { throw new Error("Keine Verbindung zum Server. Bitte prüfe das Netz und versuche es erneut."); }
  // Ohne gültige Anmeldung leitet der Server auf die Anmeldeseite um.
  if (res.redirected && new URL(res.url).pathname === "/login") throw new Error("Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.");
  const data = await res.json().catch(() => null);
  if (!res.ok || data === null) throw new Error(data?.error || "Der Server antwortet gerade nicht richtig. Bitte versuche es gleich noch einmal.");
  return data;
}
export function useAction() {
  const client = useQueryClient();
  return useMutation({
    // "message" benennt die Aenderung konkret oder meldet sie selbst anhand der
    // Antwort; ohne Angabe bleibt es beim allgemeinen Hinweis.
    mutationFn: ({ url, method = "POST", data }: { url: string; method?: string; data?: unknown; message?: string | ((result: unknown) => void) }) => json(url, { method, headers: { "Content-Type": "application/json" }, ...(data !== undefined ? { body: JSON.stringify(data) } : {}) }),
    onSuccess: (result, { message }) => { if (typeof message === "function") message(result); else toast.success(message ?? "Gespeichert"); client.invalidateQueries(); },
    onError: (error: Error) => toast.error(error.message),
  });
}
export function ErrorMessage({ error }: { error: Error | null }) {
  return error ? <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error.message}</p> : null;
}
export function dateLabel(date: string) { return new Date(date.slice(0,10) + "T12:00:00Z").toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", weekday: "short", day: "2-digit", month: "2-digit" }); }
export const selectClass = "h-10 w-full rounded-[var(--radius)] border border-input bg-card px-3 text-sm";
