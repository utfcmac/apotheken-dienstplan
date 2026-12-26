"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ErrorMessage, json } from "@/components/workforce/client";

type Preview = { lastWorked: string | null; keepUntil: string | null; comingShifts: number; sameName: boolean; otherOrgs: boolean };
const day = (d: string) => d.split("-").reverse().join(".");

/** Rückfrage vor dem endgültigen Löschen: was verschwindet, was bleibt und was vorher zu sichern ist. */
export function EraseAccountDialog({ memberId, name, open, onOpenChange }: { memberId: string; name: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter(), queryClient = useQueryClient();
  const [confirmed, setConfirmed] = useState(false);
  const path = `/api/employees/${memberId}/erase`;
  const erase = useMutation({
    mutationFn: () => json(path, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: true }) }),
    onSuccess: () => {
      toast.success("Konto endgültig gelöscht");
      // Die Seite dieser Person gibt es nicht mehr: erst weg, dann alles neu laden.
      router.replace("/employees");
      queryClient.removeQueries({ predicate: (q) => q.queryKey.includes(memberId) });
      queryClient.invalidateQueries();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  // Waehrend und nach dem Loeschen nicht mehr nachladen: Das Konto gibt es dann nicht mehr.
  const { data, error, isLoading } = useQuery({ queryKey: ["erase-preview", memberId], queryFn: () => json<Preview>(path), enabled: open && !erase.isPending && !erase.isSuccess, retry: false });
  const change = (value: boolean) => { if (erase.isPending) return; setConfirmed(false); onOpenChange(value); };

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Konto endgültig löschen?</DialogTitle>
          <DialogDescription>Das Konto von {name} wird gelöscht. Das lässt sich nicht rückgängig machen.</DialogDescription>
        </DialogHeader>
        <ErrorMessage error={error} />
        {isLoading && <p className="text-sm text-muted-foreground">Lädt …</p>}
        {data && (
          <div className="space-y-4 text-sm">
            <section>
              <h3 className="text-sm font-semibold">Das verschwindet</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                <li>Name, Anmeldung, Kontaktdaten und Notfallkontakte</li>
                <li>Abwesenheiten mit Gründen, Urlaubskonto und Stundenkonto</li>
                <li>Notizen, Anträge und empfangene Nachrichten</li>
                {data.comingShifts > 0 && <li>{data.comingShifts === 1 ? "Eine künftige Schicht, sie ist danach wieder offen" : `${data.comingShifts} künftige Schichten, sie sind danach wieder offen`}</li>}
              </ul>
            </section>
            <section>
              <h3 className="text-sm font-semibold">Das bleibt, aber ohne Namen</h3>
              <p className="mt-1">Vergangene Schichten und Arbeitszeiten sowie Nachrichten an andere. Dort steht dann „Gelöschtes Konto“.</p>
            </section>
            {data.lastWorked && (
              <section className="space-y-2 rounded-md border border-warn/40 bg-warn/5 p-3">
                <h3 className="text-sm font-semibold">Arbeitszeiten vorher sichern</h3>
                <p>
                  Letzter Arbeitstag: {day(data.lastWorked)}. Nachweise über Arbeitszeiten müssen meist mindestens zwei Jahre aufbewahrt werden{data.keepUntil ? `, hier also bis ${day(data.keepUntil)}` : ". Diese Zeit ist hier vorbei"}. Für Lohnunterlagen gelten längere Fristen. Nach dem Löschen lassen sich die Zeiten niemandem mehr zuordnen. Im Zweifel frag dein Steuerbüro.
                </p>
                <Button asChild variant="outline" size="sm"><a href={`/api/employees/${memberId}/work-times`} download><Download className="size-4" />Arbeitszeiten herunterladen</a></Button>
              </section>
            )}
            <p className="text-muted-foreground">
              Sicherungen der Datenbank enthalten die Daten weiter, bis auch sie gelöscht sind. Steht der Name in Texten nur als Vorname oder abgekürzt, bleibt er dort stehen.
              {data.sameName && " Eine weitere Person trägt denselben Namen, deshalb bleibt er in Notizen und Nachrichten unverändert."}
              {data.otherOrgs && " Die Person gehört auch zu einem anderen Betrieb auf diesem Server, dort bleibt ihr Konto bestehen."}
            </p>
            <label className="flex items-start gap-2 font-medium">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
              {data.lastWorked ? "Die Arbeitszeiten sind gesichert oder werden nicht mehr gebraucht." : "Ja, dieses Konto endgültig löschen."}
            </label>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => change(false)} disabled={erase.isPending}>Abbrechen</Button>
          <Button variant="destructive" onClick={() => erase.mutate()} disabled={!data || !confirmed || erase.isPending}>
            {erase.isPending && <Loader2 className="size-4 animate-spin" />}
            Endgültig löschen
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
