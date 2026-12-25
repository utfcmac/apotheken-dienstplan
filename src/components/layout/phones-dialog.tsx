"use client";

import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ErrorMessage, json, useAction } from "@/components/workforce/client";

type Phone = { id: string; label: string; createdAt: string; lastUsedAt: string };
const day = (d: string) => new Date(d).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });

/** Handys mit angemeldeter App ansehen und einzeln abmelden. */
export function PhonesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const query = useQuery({ queryKey: ["phones"], queryFn: () => json<{ phones: Phone[] }>("/api/me/phones"), enabled: open });
  const action = useAction();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Handys mit der App</DialogTitle><DialogDescription>Handy verloren? Hier meldest du es ab. Ein neues Passwort meldet alle Handys ab.</DialogDescription></DialogHeader>
        <ErrorMessage error={query.error} />
        {query.data && (query.data.phones.length ? (
          <ul className="divide-y rounded-[var(--radius)] border text-sm">
            {query.data.phones.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.label || "Handy"}</span><span className="block text-muted-foreground">Seit {day(p.createdAt)} · zuletzt benutzt {day(p.lastUsedAt)}</span></span>
                <Button size="sm" variant="outline" disabled={action.isPending} onClick={() => action.mutate({ url: "/api/me/phones", method: "DELETE", data: { id: p.id }, message: "Handy abgemeldet" }, { onSuccess: () => void query.refetch() })}>Abmelden</Button>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Auf keinem Handy ist die App angemeldet.</p>)}
      </DialogContent>
    </Dialog>
  );
}
