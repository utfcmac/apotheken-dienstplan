"use client";

import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, RefreshCw, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { ErrorMessage, json, selectClass, useAction } from "@/components/workforce/client";
import { BUNDESLAENDER, landName, MAX_WEITERE } from "@/lib/schulferien";
import { cn } from "@/lib/utils";
import { DoppelteFerien } from "./doppelte-ferien";

type Auswahl = { main: string | null; states: string[]; auto: boolean; loadedAt: string | null; failedAt: string | null };
const zeit = (d: string) => new Date(d).toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
// Unter "settings", damit ein neues Hauptland hier sofort ankommt.
const useAuswahl = () => useQuery({ queryKey: ["settings", "schulferien"], queryFn: () => json<Auswahl>("/api/school-holidays") });

/** Bundesland fuer Import und eigene Eintraege: nur die gewaehlten, das Hauptland ist vorbelegt. */
export function LandWahl() {
  const { data } = useAuswahl();
  return (
    <label>Bundesland
      <select key={data?.main} name="region" defaultValue={data?.main ?? ""} className={selectClass}>
        {data && [data.main, ...data.states].map((s) => s && <option key={s} value={s}>{landName(s)}</option>)}
        <option value="">Ohne Zuordnung</option>
      </select>
    </label>
  );
}

/** Schulferien mehrerer Bundeslaender: Auswahl, automatisches Laden, Kalenderdatei als Ersatz. */
export function SchoolHolidaySettings() {
  const query = useAuswahl(), action = useAction(), file = useRef<HTMLInputElement>(null), form = useRef<HTMLFormElement>(null);
  const [importing, setImporting] = useState(false);
  const d = query.data;
  // Der Haken folgt sofort; gespeichert ist er, sobald der Server antwortet.
  const [pending, setPending] = useState<{ states: string[]; auto: boolean } | null>(null);
  const shown = pending ?? d;
  const warn = (result: unknown) => {
    const { failed } = result as { failed: string[] };
    if (failed.length) toast.warning("Termine für " + failed.map(landName).join(", ") + " konnten nicht geladen werden. Vorhandene Termine bleiben sichtbar.");
  };
  const save = (next: { states: string[]; auto: boolean }) => {
    setPending(next);
    action.mutate({ url: "/api/school-holidays", method: "PUT", data: next, message: "Auswahl gespeichert" }, { onSuccess: warn, onSettled: () => query.refetch().finally(() => setPending(null)) });
  };
  return (
    <Card className="space-y-4 p-6">
      <div className="max-w-xl">
        <h3 className="font-semibold">Schulferien</h3>
        <p className="mt-1 text-sm text-muted-foreground">Erscheinen je Bundesland als Streifen in der Jahresübersicht und im Monatsplan. Feiertage und Sollstunden richten sich weiter nur nach dem Hauptland.</p>
      </div>
      <ErrorMessage error={query.error} />
      {d && shown && (
        <>
          <p className="text-sm">Hauptland: <strong className="font-semibold">{landName(d.main) ?? "noch nicht gewählt"}</strong><span className="text-muted-foreground"> · einstellbar unter Feiertage</span></p>
          <fieldset disabled={action.isPending}>
            <legend className="text-sm font-medium">Weitere Bundesländer <span className="font-normal text-muted-foreground">(höchstens {MAX_WEITERE})</span></legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {BUNDESLAENDER.filter((b) => b.code !== d.main).map((b) => {
                const on = shown.states.includes(b.code);
                return (
                  <button key={b.code} type="button" aria-pressed={on} disabled={!on && shown.states.length >= MAX_WEITERE} onClick={() => save({ auto: shown.auto, states: on ? shown.states.filter((s) => s !== b.code) : [...shown.states, b.code] })}
                    className={cn("min-h-9 rounded-[var(--radius)] border px-3 text-[13px] transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50", on ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}>
                    {b.name}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t pt-4 text-sm">
            <label className="flex items-center gap-2"><Switch checked={shown.auto} disabled={action.isPending} onCheckedChange={(auto) => save({ states: shown.states, auto })} />Termine automatisch laden</label>
            <Button variant="outline" size="sm" disabled={action.isPending || !shown.auto || (!d.main && !d.states.length)} onClick={() => action.mutate({ url: "/api/school-holidays", message: "Abfrage beendet" }, { onSuccess: warn })}>
              {action.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}Jetzt laden
            </Button>
            <Button variant="outline" size="sm" aria-expanded={importing} onClick={() => setImporting(!importing)}><Upload className="size-3.5" />Kalenderdatei importieren</Button>
          </div>
          {importing && (
            <form ref={form} className="flex flex-wrap items-end gap-3 text-sm" onSubmit={(e) => { e.preventDefault(); file.current?.click(); }}>
              <LandWahl />
              <Button type="submit" disabled={action.isPending}>Datei wählen (.ics)</Button>
              <input ref={file} type="file" accept=".ics,text/calendar" className="hidden" aria-label="Kalenderdatei wählen" onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                if (f.size > 500_000) return void toast.error("Die Datei ist zu groß.");
                action.mutate({ url: "/api/periods", data: { ics: await f.text(), region: new FormData(form.current!).get("region") || null }, message: "Ferien übernommen" });
              }} />
            </form>
          )}
          <DoppelteFerien />
          <div className="space-y-1 text-[12.5px] text-muted-foreground">
            {d.failedAt && <p className="text-warn">Beim letzten Versuch am {zeit(d.failedAt)} kam nicht für jedes Land eine Antwort. Vorhandene Termine bleiben sichtbar, der nächste Versuch folgt automatisch.</p>}
            <p>{d.loadedAt ? "Zuletzt vollständig geladen am " + zeit(d.loadedAt) + ". " : ""}Quelle: <a className="underline underline-offset-2" href="https://www.openholidaysapi.org/" target="_blank" rel="noreferrer">OpenHolidays</a> (offene Daten, <a className="underline underline-offset-2" href="https://opendatacommons.org/licenses/odbl/" target="_blank" rel="noreferrer">Lizenz ODbL</a>). Übertragen werden nur Bundesland und Zeitraum.</p>
          </div>
        </>
      )}
    </Card>
  );
}
