import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Zeile unter dem Plankopf, in jeder Ansicht gleich hoch: links die Lage, rechts die Werkzeuge. */
export function PlanLeiste({ className, children }: { className?: string; children?: React.ReactNode }) {
  return <div className={cn("flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 py-3 print:hidden", className)}>{children}</div>;
}

const EINZAHL: Record<string, string> = { Schichten: "Schicht", "eigene Schichten": "eigene Schicht", "offene Plätze": "offener Platz" };

/** Eine Zahl mit Beschriftung. Farbe steht nie allein - jede Angabe traegt ihre Beschriftung. */
export function Kennwert({ zahl, label, warnung }: { zahl: number; label: string; warnung?: boolean }) {
  return (
    <span className="flex items-baseline gap-1.5 px-3 first:pl-0">
      <span className={cn("app-kennzahl text-[15px]", warnung && zahl > 0 ? "text-destructive" : "text-foreground")}>{zahl}</span>
      <span className="text-[12.5px] text-muted-foreground">{(zahl === 1 && EINZAHL[label]) || label}</span>
    </span>
  );
}

/** Platzhalter aller Ansichten. Er erscheint verzoegert, damit kurze Ladezeiten nicht flackern. */
export function PlanLaden() {
  return (
    <div className="animate-in delay-150 duration-150 fade-in fill-mode-both" aria-busy="true" aria-label="Dienstplan wird geladen">
      <PlanLeiste>
        <Skeleton className="h-4 w-56" />
      </PlanLeiste>
      <div className="app-panel overflow-hidden">
        <div className="app-panel-kopf border-b px-4 py-3">
          <Skeleton className="h-4 w-40" />
        </div>
        <div className="space-y-3 p-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      </div>
    </div>
  );
}
