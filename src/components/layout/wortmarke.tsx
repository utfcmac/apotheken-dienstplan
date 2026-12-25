import { CalendarDays } from "lucide-react";
import { cn } from "@/lib/utils";

/** Name der Anwendung - an einer Stelle, damit er sich leicht aendern laesst. */
export const APP_NAME = "Apotheken-Dienstplan";

export function Wortmarke({ className, nurZeichen = false }: { className?: string; nurZeichen?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-[15px] font-semibold tracking-[-0.02em] whitespace-nowrap", className)}>
      <CalendarDays className="size-5 shrink-0" aria-hidden="true" />
      {!nurZeichen && <span>{APP_NAME}</span>}
    </span>
  );
}
