"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CopyPlus, Loader2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { dateLabel, json, selectClass } from "@/components/workforce/client";

const send = (method: string, data: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });

/** Woche in kommende Wochen übernehmen, auch im Wechsel (A/B-Wochen). */
export function CopyWeek({ scheduleId }: { scheduleId: string }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline" size="sm" className="gap-1.5"><CopyPlus className="size-3.5" />Woche kopieren</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Woche kopieren</DialogTitle>
          <DialogDescription>Übernimmt diese Woche als Entwurf in kommende Wochen. Wochen mit vorhandenen Schichten bleiben unverändert, an Feiertagen entstehen keine Schichten.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setBusy(true);
          try {
            const r = await json<{ created: string[]; skipped: string[]; unassigned: number }>(`/api/schedules/${scheduleId}/copy-week`, send("POST", { weeks: Number(f.get("weeks")), every: Number(f.get("every")), withPeople: f.get("people") === "on" }));
            toast.success(r.created.length ? `Angelegt: ${r.created.join(", ")}` : "Keine Woche angelegt", {
              description: [r.skipped.length && `Übersprungen, weil schon geplant: ${r.skipped.join(", ")}`, r.unassigned && `${r.unassigned} Einteilungen offen, weil Personen nicht verfügbar sind`].filter(Boolean).join(". ") || undefined,
              duration: 10000,
            });
            client.invalidateQueries();
            setOpen(false);
          } catch (error) { toast.error(error instanceof Error ? error.message : "Kopieren fehlgeschlagen."); } finally { setBusy(false); }
        }}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm">Anzahl Wochen<Input name="weeks" type="number" min={1} max={26} defaultValue={1} required /></label>
            <label className="text-sm">Abstand<select name="every" className={selectClass} defaultValue="1"><option value="1">Jede Woche</option><option value="2">Jede 2. Woche</option><option value="3">Jede 3. Woche</option><option value="4">Jede 4. Woche</option></select></label>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="people" defaultChecked />Eingeteilte Personen übernehmen, wenn sie verfügbar sind</label>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setOpen(false)}>Abbrechen</Button><Button disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />}Kopieren</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Proposal = { shiftId: string; userId: string; name: string; date: string; shiftFrom: string; shiftTo: string; title: string | null; insteadOf: string | null };

/** Vorschlag berechnen, ansehen, einzelne Zeilen abwaehlen, übernehmen. */
export function AutoPlan({ scheduleId }: { scheduleId: string }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [overtime, setOvertime] = useState(0);
  const [result, setResult] = useState<{ openSlots: number; proposals: Proposal[] } | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const key = (p: Proposal) => p.shiftId + ":" + p.userId;
  const chosen = result?.proposals.filter((p) => !off.has(key(p))) ?? [];

  async function run(work: () => Promise<void>) {
    setBusy(true);
    try { await work(); } catch (error) { toast.error(error instanceof Error ? error.message : "Das hat nicht geklappt."); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) { setResult(null); setOff(new Set()); } }}>
      <DialogTrigger asChild><Button variant="outline" size="sm" className="gap-1.5"><Wand2 className="size-3.5" />Automatisch besetzen</Button></DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Offene Schichten automatisch besetzen</DialogTitle>
          <DialogDescription>Berücksichtigt Qualifikation, Abwesenheiten, Verfügbarkeit, Arbeitstage, Ruhezeiten, Vertragsstunden und eine faire Verteilung der Samstage. Bereits Eingeteilte bleiben; nur wer ausfällt, wird ersetzt. Die Berechnung läuft auf eurem Server.</DialogDescription>
        </DialogHeader>
        <label className="block text-sm">Erlaubte Mehrarbeit pro Person und Woche (Stunden)<Input type="number" min={0} max={20} step={0.5} value={overtime} onChange={(e) => { setOvertime(Number(e.target.value)); setResult(null); }} className="mt-1 block w-28" /></label>
        {result && (result.proposals.length ? (
          <>
            <p className="text-sm">{result.proposals.length} von {result.openSlots} offenen Plätzen lassen sich besetzen.</p>
            <ul className="max-h-[45vh] divide-y overflow-y-auto rounded-[var(--radius)] border">
              {result.proposals.map((p) => (
                <li key={key(p)}>
                  <label className="flex items-center gap-3 px-3 py-2 text-[13px]">
                    <input type="checkbox" checked={!off.has(key(p))} onChange={() => setOff((old) => { const next = new Set(old); if (!next.delete(key(p))) next.add(key(p)); return next; })} />
                    <span className="min-w-0 flex-1 sm:flex">
                      <span className="tabular block w-40 shrink-0">{dateLabel(p.date)} {p.shiftFrom}–{p.shiftTo}</span>
                      <span className="block truncate text-muted-foreground">{p.title}</span>
                    </span>
                    <span className="min-w-0 text-right font-medium">{p.name}{p.insteadOf && <span className="block text-[12px] font-normal text-muted-foreground">statt {p.insteadOf}</span>}</span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        ) : <p className="text-sm text-muted-foreground">{result.openSlots ? "Für die offenen Plätze ist niemand passend und verfügbar. Prüfe Qualifikationen, Arbeitstage und Vertragsstunden oder erlaube etwas Mehrarbeit." : "Es gibt keine offenen Plätze."}</p>)}
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Abbrechen</Button>
          <Button variant={chosen.length ? "outline" : "default"} disabled={busy} onClick={() => run(async () => { setOff(new Set()); setResult(await json(`/api/schedules/${scheduleId}/auto-plan`, send("POST", { overtimeHours: overtime }))); })}>
            {busy && <Loader2 className="size-4 animate-spin" />}{result ? "Neu berechnen" : "Vorschlag berechnen"}
          </Button>
          {chosen.length > 0 && (
            <Button disabled={busy} onClick={() => run(async () => {
              const r = await json<{ assigned: number; failed: string[] }>(`/api/schedules/${scheduleId}/auto-plan`, send("PUT", { assignments: chosen.map(({ shiftId, userId }) => ({ shiftId, userId })) }));
              toast.success(r.assigned === 1 ? "1 Einteilung übernommen" : `${r.assigned} Einteilungen übernommen`, { description: r.failed.join(" ") || undefined });
              client.invalidateQueries();
              setOpen(false);
            })}>{chosen.length} übernehmen</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
