import type { Spanne, Stufe } from "@/lib/besetzung";
import { cn } from "@/lib/utils";

const prozent = (n: number) => n * 100 + "%";

/** Rot und schraffiert: die Luecke ist auch ohne Farbe zu erkennen. */
const SCHRAFFUR = { backgroundImage: "repeating-linear-gradient(135deg, color-mix(in oklab, var(--destructive) 55%, transparent) 0 2px, color-mix(in oklab, var(--destructive) 12%, transparent) 2px 6px)" };

/**
 * Treppenkurve "Personen vor Ort". Gruen: Mindestbesetzung erreicht, rot
 * schraffiert: Luecke, grau: dort gilt keine Regel. Die gestrichelte Linie ist
 * die Mindestzahl aller Personen.
 */
export function Treppe({ stufen, achse, max, sollLinie = true, zahlen = false }: { stufen: Stufe[]; achse: Spanne; max: number; sollLinie?: boolean; zahlen?: boolean }) {
  const breite = achse.bis - achse.von;
  return (
    <span aria-hidden="true" className="absolute inset-0 block">
      {stufen.map((s) => {
        const von = Math.max(s.von, achse.von), bis = Math.min(s.bis, achse.bis);
        if (von >= bis || (!s.anzahl && !s.soll && !s.luecke)) return null;
        const lage = { left: prozent((von - achse.von) / breite), width: prozent((bis - von) / breite) };
        const farbe = s.luecke ? "text-destructive" : s.geregelt ? "text-ok" : "text-muted-foreground";
        return (
          <span key={s.von} className={cn("absolute inset-y-0 block", farbe)} style={lage}>
            {s.luecke && <span className="absolute inset-x-0 bottom-0 block" style={{ height: prozent(Math.max(s.anzahl, s.soll ?? 0, 1) / max), ...SCHRAFFUR }} />}
            <span className={cn("absolute inset-x-0 bottom-0 block border-t-2 border-current", !s.luecke && "bg-current/15")} style={{ height: prozent(s.anzahl / max) }} />
            {sollLinie && s.soll !== null && <span className="absolute inset-x-0 block border-t border-dashed border-foreground/70" style={{ bottom: prozent(s.soll / max) }} />}
            {zahlen && (bis - von) / breite > 0.035 && (
              <span className={cn("tabular absolute inset-x-0 bottom-1 block text-center text-[12px] leading-none font-semibold", !s.luecke && "text-foreground")}>
                <span className={cn(s.luecke && "rounded-sm bg-card px-1 py-px")}>{s.anzahl}</span>
              </span>
            )}
          </span>
        );
      })}
    </span>
  );
}
