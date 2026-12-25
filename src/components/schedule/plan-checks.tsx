"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ChevronDown, Info } from "lucide-react";
import { dateLabel, json } from "@/components/workforce/client";
import { cn } from "@/lib/utils";
import type { PlanIssue } from "@/lib/checks";

/** Hinweise des Servers zu Besetzung und Arbeitszeit; laedt nach jeder Planaenderung neu. */
export function usePlanIssues(scheduleId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["schedule", "checks", scheduleId],
    queryFn: () => json<{ issues: PlanIssue[] }>(`/api/schedules/${scheduleId}/checks`),
    enabled: enabled && !!scheduleId,
  });
}

export function PlanChecks({ scheduleId }: { scheduleId: string }) {
  const query = usePlanIssues(scheduleId, true);
  const [open, setOpen] = useState(false);
  if (query.error) return <p className="mb-4 text-[13px] text-destructive">Die Hinweise zum Plan konnten nicht geladen werden.</p>;
  // Gleich hoch wie die fertige Zeile, damit der Plan darunter nicht nachrutscht.
  if (!query.data) return <div className="app-panel mb-4 h-[45px]" aria-busy="true" />;
  const issues = query.data.issues, urgent = issues.filter((i) => i.level === "error").length, warnings = issues.filter((i) => i.level === "warn").length;
  if (!issues.length) {
    return (
      <p className="app-panel mb-4 flex h-[45px] items-center gap-2 px-4 text-[14px] text-ok">
        <CheckCircle2 className="size-4" />Mindestbesetzung und Arbeitszeiten sind in Ordnung.
      </p>
    );
  }
  const summary = [
    urgent && `${urgent} ${urgent === 1 ? "Besetzungslücke" : "Besetzungslücken"}`,
    warnings && `${warnings} ${warnings === 1 ? "Hinweis" : "Hinweise"} zur Arbeitszeit`,
    issues.length - urgent - warnings > 0 && `${issues.length - urgent - warnings}× über Vertragszeit`,
  ].filter(Boolean).join(" · ");
  return (
    <section className="app-panel mb-4 overflow-hidden">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-[14px] font-medium hover:bg-[var(--flaeche-kopf)]">
        <AlertTriangle className={cn("size-4 shrink-0", urgent ? "text-destructive" : "text-warn")} />
        <span className="flex-1">{summary}</span>
        <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <ul className="max-h-80 divide-y divide-[var(--linie-fein)] overflow-y-auto border-t">
          {issues.map((i) => (
            <li key={i.key} className="flex items-start gap-2 px-4 py-2 text-[13px]">
              {i.level === "info" ? <Info className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" /> : <AlertTriangle className={cn("mt-0.5 size-3.5 shrink-0", i.level === "error" ? "text-destructive" : "text-warn")} />}
              <span className="tabular w-20 shrink-0 text-muted-foreground">{i.kind === "week" || i.kind === "contract" ? "Woche" : dateLabel(i.date)}</span>
              <span>{i.text}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
