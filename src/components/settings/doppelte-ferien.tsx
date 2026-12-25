"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useAction } from "@/components/workforce/client";
import { doppelteFerien, landName } from "@/lib/schulferien";
import { usePeriods } from "./period-settings";

const kurz = (d: string) => d.slice(8) + "." + d.slice(5, 7) + ".";
const zeitraum = (p: { from: string; to: string }) => (p.from === p.to ? "" : kurz(p.from) + "–") + kurz(p.to) + p.to.slice(0, 4);

/** Ältere Ferien ohne Bundesland, die inzwischen auch geladen sind: erst zeigen, dann auf Klick entfernen. */
export function DoppelteFerien() {
  const ferien = usePeriods().data?.periods.filter((p) => p.kind === "SCHOOL_HOLIDAY") ?? [], action = useAction();
  const [behalten, setBehalten] = useState<string[]>([]);
  const doppelt = doppelteFerien(ferien.filter((p) => !p.automatic), ferien.filter((p) => p.automatic));
  if (!doppelt.length) return null;
  const weg = doppelt.filter((d) => !behalten.includes(d.eintrag.id));
  return (
    <section aria-label="Doppelte Ferientermine" className="space-y-3 rounded-[var(--radius)] border p-4 text-sm">
      <div>
        <h4 className="font-semibold">{doppelt.length === 1 ? "Ein älterer Eintrag ist" : doppelt.length + " ältere Einträge sind"} doppelt</h4>
        <p className="mt-1 text-muted-foreground">Sie haben kein Bundesland und decken sich mit geladenen Ferien. In der Jahresübersicht stehen sie deshalb zweimal. Nimm den Haken weg, wenn ein Eintrag bleiben soll.</p>
      </div>
      <ul className="max-h-80 divide-y overflow-y-auto border-y">
        {doppelt.map(({ eintrag, geladen }) => (
          <li key={eintrag.id}>
            <label className="flex cursor-pointer items-start gap-3 py-2">
              <Checkbox className="mt-0.5" checked={!behalten.includes(eintrag.id)} onCheckedChange={(an) => setBehalten(an ? behalten.filter((id) => id !== eintrag.id) : [...behalten, eintrag.id])} />
              <span className="min-w-0">
                {eintrag.name} <span className="tabular text-muted-foreground">{zeitraum(eintrag)}</span>
                <span className="block text-[12.5px] text-muted-foreground">Geladen: {landName(geladen.region)}, {geladen.name} <span className="tabular">{zeitraum(geladen)}</span></span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <Button size="sm" variant="outline" disabled={action.isPending || !weg.length} onClick={() => action.mutate({ url: "/api/periods", method: "DELETE", data: { ids: weg.map((d) => d.eintrag.id) }, message: weg.length === 1 ? "Eintrag entfernt" : weg.length + " Einträge entfernt" })}>
        {!weg.length ? "Nichts ausgewählt" : weg.length === 1 ? "1 Eintrag entfernen" : weg.length + " Einträge entfernen"}
      </Button>
    </section>
  );
}
