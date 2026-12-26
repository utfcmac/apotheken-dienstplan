import Link from "next/link";
import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const PFEIL = "flex h-full w-9 items-center justify-center text-muted-foreground transition-colors";

function Pfeil({ ziel, icon: Icon }: { ziel: { href: string | null; label: string }; icon: LucideIcon }) {
  // Ohne Ziel bleibt der Platz belegt, damit beim Wechsel der Ansicht nichts verrutscht.
  if (!ziel.href) return <span aria-hidden="true" className={cn(PFEIL, "opacity-35")}><Icon className="size-4" /></span>;
  return (
    <Link href={ziel.href} aria-label={ziel.label} className={cn(PFEIL, "hover:bg-muted hover:text-foreground")}>
      <Icon className="size-4" />
    </Link>
  );
}

interface ZeitraumKopfProps {
  zurueck: { href: string | null; label: string };
  weiter: { href: string | null; label: string };
  heute: { href: string; onClick?: (e: React.MouseEvent<HTMLAnchorElement>) => void };
  /** Kleine Zeile ueber dem Zeitraum */
  name: string;
  /** Zeitraum als Ueberschrift */
  children: React.ReactNode;
  /** Ohne Umschalter bleibt der Kopf auch auf dem Handy einzeilig. */
  umschalter?: React.ReactNode;
}

/**
 * Gemeinsamer Kopf von Dienstplan und Abwesenheiten. Pfeile, "Heute", Zeitraum
 * und Umschalter stehen immer an derselben Stelle; die Reihenfolge ist so
 * gewaehlt, dass wechselnde Textlaengen keinen Knopf verschieben. Die Hoehe
 * steht als --plan-kopf-hoehe in globals.css.
 */
export function ZeitraumKopf({ zurueck, weiter, heute, name, children, umschalter }: ZeitraumKopfProps) {
  return (
    <header data-plan-kopf data-einzeilig={!umschalter || undefined} className="sticky top-[var(--kopf-hoehe)] z-20 -mx-4 -mt-5 h-[var(--plan-kopf-hoehe)] border-b bg-background px-4 md:-mx-6 md:px-6 lg:-mx-8 lg:px-8">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2 lg:flex-nowrap">
        <div className="flex h-10 min-w-0 flex-1 items-center gap-2 sm:gap-3">
          <div className="flex h-9 shrink-0 items-center overflow-hidden rounded-[var(--radius)] border bg-card">
            <Pfeil ziel={zurueck} icon={ChevronLeft} />
            <span className="h-full w-px bg-border" aria-hidden="true" />
            <Pfeil ziel={weiter} icon={ChevronRight} />
          </div>
          <Link href={heute.href} onClick={heute.onClick} className="flex h-9 shrink-0 items-center rounded-[var(--radius)] border bg-card px-3 text-[13px] font-medium transition-colors hover:bg-muted">
            Heute
          </Link>
          <div className="min-w-0">
            <p className="app-label truncate">{name || "\u00a0"}</p>
            {children}
          </div>
        </div>
        {umschalter}
      </div>
    </header>
  );
}

/** Segmentschalter der Ansichten: eine Kante, innen nur Haarlinien. Auf dem Handy ueber die ganze Breite. */
export function AnsichtSchalter<K extends string>({ aktiv, ansichten, pfade }: { aktiv: K; ansichten: readonly { key: K; label: string; icon: LucideIcon }[]; pfade: Record<K, string> }) {
  return (
    <div role="group" aria-label="Ansicht" className="flex h-9 w-full items-center overflow-hidden rounded-[var(--radius)] border bg-card lg:w-auto">
      {ansichten.map(({ key, label, icon: Icon }) => (
        <Link
          key={key}
          href={pfade[key]}
          aria-current={aktiv === key ? "page" : undefined}
          className={cn(
            "flex h-full flex-1 items-center justify-center gap-1.5 border-l px-2 text-[13px] font-medium transition-colors first:border-l-0 sm:px-3 lg:flex-none",
            aktiv === key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"
          )}
        >
          <Icon className="size-3.5" />
          {label}
        </Link>
      ))}
    </div>
  );
}
