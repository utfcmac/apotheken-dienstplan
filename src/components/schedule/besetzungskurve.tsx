"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { json } from "@/components/workforce/client";
import { gemeinsameAchse, hoechstwert, type Spanne } from "@/lib/besetzung";
import type { Besetzung, BesetzungTag } from "@/lib/besetzung-laden";
import { cn } from "@/lib/utils";
import { TagesBesetzungDialog } from "./tagesbesetzung";
import { Treppe } from "./treppe";

export type BesetzungAnzeige = { tage: Map<string, BesetzungTag> | null; achse: Spanne; max: number; oeffnen: (date: string) => void };

/** Besetzung eines Zeitraums samt Tagesansicht; dialog gehoert einmal in die Seite. */
export function useBesetzung({ branchId, von, bis, aktiv }: { branchId: string; von: string; bis: string; aktiv: boolean }) {
  const [offen, setOffen] = useState<string | null>(null);
  // Unter "schedule", damit jede Planaenderung auch die Kurven neu laedt.
  const query = useQuery({
    queryKey: ["schedule", "besetzung", branchId, von, bis],
    queryFn: () => json<Besetzung>(`/api/branches/${branchId}/staffing?von=${von}&bis=${bis}`),
    enabled: aktiv,
  });
  const liste = aktiv ? query.data?.tage : undefined, geplant = liste?.filter((t) => t.geplant) ?? [];
  const anzeige: BesetzungAnzeige | null = aktiv && !query.error
    ? { tage: liste ? new Map(liste.map((t) => [t.date, t])) : null, achse: gemeinsameAchse(geplant), max: hoechstwert(geplant), oeffnen: setOffen }
    : null;
  const tag = liste?.find((t) => t.date === offen);
  return {
    anzeige,
    fehler: aktiv ? query.error : null,
    dialog: tag ? <TagesBesetzungDialog key={tag.date} tag={tag} branchId={branchId} onClose={() => setOffen(null)} /> : null,
  };
}

const beschreibung = (tag: BesetzungTag) => (tag.luecken.length ? tag.luecken.map((l) => l.text).join("; ") : tag.kurz);
const KNOPF = "block w-full cursor-pointer text-left transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset print:hidden";

/** Wochenplan: Kurve ueber den Schichten eines Tages, darunter die Lage in Worten. */
export function BesetzungsKurve({ anzeige, date }: { anzeige: BesetzungAnzeige | null; date: string }) {
  if (!anzeige) return null;
  const tag = anzeige.tage?.get(date);
  // Platzhalter in gleicher Hoehe, damit die Schichten nicht nachrutschen.
  if (!tag) return <div className="h-[85px] border-b print:hidden" aria-busy="true" />;
  const luecke = tag.luecken.length > 0;
  return (
    <button type="button" data-besetzung={date} aria-haspopup="dialog" aria-label={"Besetzung ansehen: " + beschreibung(tag)} title={beschreibung(tag)} onClick={() => anzeige.oeffnen(date)} className={cn(KNOPF, "flex min-h-[85px] flex-col border-b bg-card px-2 pt-2 pb-1.5")}>
      <span className="relative block h-[50px] w-full shrink-0 border-b border-foreground/25">
        <Treppe stufen={tag.stufen} achse={anzeige.achse} max={anzeige.max} />
      </span>
      <span className={cn("tabular mt-1.5 flex items-start gap-1 text-[11.5px] leading-[15px]", luecke ? "font-medium text-destructive" : "text-muted-foreground")}>
        {luecke && <AlertTriangle className="mt-px size-3 shrink-0" />}
        <span className="min-w-0 break-words">{tag.kurz}</span>
      </span>
    </button>
  );
}

/** Monatsplan: dieselbe Kurve als flaches Band ohne Text. */
export function BesetzungsBand({ anzeige, date, className }: { anzeige: BesetzungAnzeige | null; date: string; className?: string }) {
  if (!anzeige) return null;
  const tag = anzeige.tage?.get(date);
  if (!tag?.geplant || (!tag.achse && !tag.luecken.length)) return <div className={cn("h-[26px] print:hidden", className)} />;
  return (
    <button type="button" data-besetzung={date} aria-haspopup="dialog" aria-label={"Besetzung ansehen: " + beschreibung(tag)} title={beschreibung(tag)} onClick={() => anzeige.oeffnen(date)} className={cn(KNOPF, "h-[26px] py-[3px]", className)}>
      <span className="relative block h-5 border-b border-foreground/25">
        <Treppe stufen={tag.stufen} achse={anzeige.achse} max={anzeige.max} sollLinie={false} />
      </span>
    </button>
  );
}
