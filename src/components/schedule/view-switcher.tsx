import Link from "next/link";
import { CalendarDays, LayoutGrid, User } from "lucide-react";
import { cn } from "@/lib/utils";

const ANSICHTEN = [
  { key: "flexible", label: "Planung", icon: LayoutGrid },
  { key: "employee", label: "Mitarbeiter", icon: User },
  { key: "month", label: "Monat", icon: CalendarDays },
] as const;

type AnsichtKey = (typeof ANSICHTEN)[number]["key"];

/** Segmentschalter der Ansichten: eine Kante, innen nur Haarlinien. Auf dem Handy ueber die ganze Breite. */
export function ViewSwitcher({ aktiv, pfade }: { aktiv: AnsichtKey; pfade: Record<AnsichtKey, string> }) {
  return (
    <div role="group" aria-label="Ansicht" className="flex h-9 w-full items-center overflow-hidden rounded-[var(--radius)] border bg-card lg:w-auto">
      {ANSICHTEN.map(({ key, label, icon: Icon }) => (
        <Link
          key={key}
          href={pfade[key]}
          aria-current={aktiv === key ? "page" : undefined}
          className={cn(
            "flex h-full flex-1 items-center justify-center gap-1.5 border-l px-3 text-[13px] font-medium transition-colors first:border-l-0 lg:flex-none",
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
