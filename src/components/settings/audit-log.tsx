"use client";

import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { ErrorMessage, json } from "@/components/workforce/client";

type Entry = { id: string; actor: string; subject: string | null; action: string; createdAt: string };

export function AuditLog() {
  const query = useQuery({ queryKey: ["audit"], queryFn: () => json<{ entries: Entry[] }>("/api/audit") });
  const entries = query.data?.entries;
  return (
    <div className="space-y-6">
      <div><h2 className="text-xl font-semibold">Protokoll</h2><p className="mt-1 text-sm text-muted-foreground">Wer hat Konten, Rollen oder Rechte geändert, wer hat eine Zusage zum Einspringen eingetragen? Gezeigt werden die letzten 200 Einträge.</p></div>
      <ErrorMessage error={query.error} />
      {query.isLoading && <p className="text-sm text-muted-foreground">Lädt …</p>}
      {entries && (
        <Card className="gap-0 py-0">
          {entries.length ? (
            <ul className="divide-y text-sm">
              {entries.map((e) => (
                <li key={e.id} className="space-y-0.5 px-4 py-3">
                  <p className="break-words">{e.subject && <span className="font-medium">{e.subject}: </span>}{e.action}</p>
                  <p className="text-xs text-muted-foreground">{new Date(e.createdAt).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "medium", timeStyle: "short" })} · {e.actor}</p>
                </li>
              ))}
            </ul>
          ) : <p className="p-6 text-sm text-muted-foreground">Noch keine Änderungen.</p>}
        </Card>
      )}
    </div>
  );
}
