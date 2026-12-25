import { cn } from "@/lib/utils";

/** Name der Anwendung - an einer Stelle, damit er sich leicht ändern laesst. */
export const APP_NAME = "Apotheken-Dienstplan";

/** Eigenes Zeichen: Kalenderblatt mit Schichtbalken. Dieselbe Form und Farbe wie das App-Symbol. */
function Zeichen({ className }: { className?: string }) {
  return (
    <svg viewBox="4 3.5 24 24" className={className} aria-hidden="true" fill="none">
      <path d="M11 5v4M21 5v4" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      <path fill="currentColor" fillRule="evenodd" d="M9.5 8h13A3.5 3.5 0 0 1 26 11.5v11a3.5 3.5 0 0 1-3.5 3.5h-13A3.5 3.5 0 0 1 6 22.5v-11A3.5 3.5 0 0 1 9.5 8zM10.5 11.6h6a1.5 1.5 0 0 1 0 3h-6a1.5 1.5 0 0 1 0-3zM15.5 16.1h6a1.5 1.5 0 0 1 0 3h-6a1.5 1.5 0 0 1 0-3zM10.5 20.6h4a1.5 1.5 0 0 1 0 3h-4a1.5 1.5 0 0 1 0-3z" />
    </svg>
  );
}

export function Wortmarke({ className, nurZeichen = false }: { className?: string; nurZeichen?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-[15px] font-semibold tracking-[-0.02em] whitespace-nowrap", className)}>
      <Zeichen className="size-6 shrink-0 rounded-[6px] bg-[var(--brand)] p-[3px] text-white" />
      {!nurZeichen && <span>{APP_NAME}</span>}
    </span>
  );
}
