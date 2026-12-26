"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { json, selectClass, useAction } from "@/components/workforce/client";
import { landName } from "@/lib/schulferien";
import { LandWahl } from "./school-holiday-settings";

export type Period = { id: string; kind: "SCHOOL_HOLIDAY" | "BLOCKED"; name: string; region: string | null; automatic: boolean; from: string; to: string };
const day = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });

// Unter "settings", damit ein neues Hauptland auch hier sofort ankommt.
export const usePeriods = () => useQuery({ queryKey: ["settings", "periods"], queryFn: () => json<{ periods: Period[] }>("/api/periods") });

/** Urlaubssperren und von Hand eingetragene oder importierte Ferien. */
export function PeriodSettings() {
  const query = usePeriods();
  const action = useAction(), [kind, setKind] = useState<Period["kind"]>("BLOCKED");
  const periods = query.data?.periods.filter((p) => !p.automatic) ?? [];
  return (
    <Card className="space-y-4 p-6">
      <div className="max-w-xl"><h3 className="font-semibold">Urlaubssperren und eigene Einträge</h3><p className="mt-1 text-sm text-muted-foreground">Eine Urlaubssperre warnt beim Beantragen und Genehmigen, blockiert aber nicht. Importierte oder selbst eingetragene Schulferien stehen ebenfalls hier.</p></div>
      <form className="flex flex-wrap items-end gap-3 text-sm" onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget, f = new FormData(form);
        action.mutate({ url: "/api/periods", data: { kind, region: f.get("region") || null, name: f.get("name"), from: f.get("from"), to: f.get("to") }, message: "Zeitraum gespeichert" }, { onSuccess: () => form.reset() });
      }}>
        <label>Art<select value={kind} onChange={(e) => setKind(e.target.value as Period["kind"])} className={selectClass}><option value="BLOCKED">Urlaubssperre</option><option value="SCHOOL_HOLIDAY">Schulferien</option></select></label>
        {kind === "SCHOOL_HOLIDAY" && <LandWahl />}
        <label className="min-w-40 flex-1">Bezeichnung<Input name="name" maxLength={100} placeholder={kind === "BLOCKED" ? "z. B. Inventur" : "z. B. Osterferien"} required /></label>
        <label>Von<Input name="from" type="date" className="block" required /></label>
        <label>Bis<Input name="to" type="date" className="block" required /></label>
        <Button disabled={action.isPending}>Hinzufügen</Button>
      </form>
      {periods.length > 0 && (
        <ul className="divide-y rounded-[var(--radius)] border text-sm">
          {periods.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-3 py-2"><span className={"size-2.5 shrink-0 rounded-full " + (p.kind === "BLOCKED" ? "bg-warn" : "bg-foreground/40")} /><span className="flex-1">{p.name}<span className="text-muted-foreground"> · {p.kind === "BLOCKED" ? "Sperre" : "Ferien" + (p.region ? " " + landName(p.region) : "")}</span></span><span className="tabular text-muted-foreground">{day(p.from)}–{day(p.to)}</span>
              <Button size="icon-sm" variant="ghost" aria-label={p.name + " löschen"} disabled={action.isPending} onClick={() => action.mutate({ url: "/api/periods", method: "DELETE", data: { id: p.id }, message: "Gelöscht" })}><Trash2 className="size-3.5" /></Button></li>
          ))}
        </ul>
      )}
    </Card>
  );
}
