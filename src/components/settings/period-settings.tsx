"use client";

import { useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { json, selectClass, useAction } from "@/components/workforce/client";

type Period = { id: string; kind: "SCHOOL_HOLIDAY" | "BLOCKED"; name: string; from: string; to: string };
const day = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });

/** Schulferien und Urlaubssperren fuer die Jahresuebersicht. */
export function PeriodSettings() {
  const query = useQuery({ queryKey: ["periods"], queryFn: () => json<{ periods: Period[] }>("/api/periods") });
  const action = useAction(), file = useRef<HTMLInputElement>(null);
  return (
    <Card className="space-y-4 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl"><h3 className="font-semibold">Schulferien und Urlaubssperren</h3><p className="mt-1 text-sm text-muted-foreground">Erscheinen in der Jahresübersicht. Eine Urlaubssperre warnt beim Beantragen und Genehmigen, blockiert aber nicht. Schulferien lassen sich als Kalenderdatei (.ics) übernehmen, wie sie viele Ferienseiten anbieten.</p></div>
        <Button variant="outline" size="sm" disabled={action.isPending} onClick={() => file.current?.click()}><Upload className="size-3.5" />Ferien importieren</Button>
        <input ref={file} type="file" accept=".ics,text/calendar" className="hidden" aria-label="Kalenderdatei wählen" onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          if (f.size > 500_000) return void toast.error("Die Datei ist zu groß.");
          action.mutate({ url: "/api/periods", data: { ics: await f.text() }, message: "Ferien übernommen" });
        }} />
      </div>
      <form className="flex flex-wrap items-end gap-3 text-sm" onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget, f = new FormData(form);
        action.mutate({ url: "/api/periods", data: { kind: f.get("kind"), name: f.get("name"), from: f.get("from"), to: f.get("to") }, message: "Zeitraum gespeichert" }, { onSuccess: () => form.reset() });
      }}>
        <label>Art<select name="kind" className={selectClass}><option value="BLOCKED">Urlaubssperre</option><option value="SCHOOL_HOLIDAY">Schulferien</option></select></label>
        <label className="min-w-40 flex-1">Bezeichnung<Input name="name" maxLength={100} placeholder="z. B. Inventur" required /></label>
        <label>Von<Input name="from" type="date" className="block" required /></label>
        <label>Bis<Input name="to" type="date" className="block" required /></label>
        <Button disabled={action.isPending}>Hinzufügen</Button>
      </form>
      {!!query.data?.periods.length && (
        <ul className="divide-y rounded-[var(--radius)] border text-sm">
          {query.data.periods.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-3 py-2"><span className={"size-2.5 shrink-0 rounded-full " + (p.kind === "BLOCKED" ? "bg-warn" : "bg-info")} /><span className="flex-1">{p.name}<span className="text-muted-foreground"> · {p.kind === "BLOCKED" ? "Sperre" : "Ferien"}</span></span><span className="tabular text-muted-foreground">{day(p.from)}–{day(p.to)}</span>
              <Button size="icon-sm" variant="ghost" aria-label={p.name + " löschen"} disabled={action.isPending} onClick={() => action.mutate({ url: "/api/periods", method: "DELETE", data: { id: p.id }, message: "Gelöscht" })}><Trash2 className="size-3.5" /></Button></li>
          ))}
        </ul>
      )}
    </Card>
  );
}
