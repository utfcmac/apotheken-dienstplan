"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CalendarOff, Info, Umbrella } from "lucide-react";
import { ErrorMessage, json } from "@/components/workforce/client";

type Impact = {
  decides: boolean;
  blocked: { name: string; from: string; to: string }[];
  overlaps: { name: string; from: string; to: string; pending: boolean; note: string | null }[];
  vacation: { year: number; days: number; before: number; after: number }[] | null;
  shortages: { label: string; need: number; left: number; from: string; to: string; days: number }[];
  others: { name: string; from: string; to: string; pending: boolean }[];
  shifts: { id: string; date: string }[];
};
const day = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" });
const span = (from: string, to: string) => (from === to ? day(from) : day(from) + "–" + day(to));
const number = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });

/** Folgen eines Zeitraums: Besetzung, Schichten, Urlaubssperre, Resturlaub. */
export function AbsenceImpact({ userId, from, to, categoryId, excludeId }: { userId: string; from: string; to: string; categoryId?: string; excludeId?: string }) {
  const valid = !!userId && !!from && !!to && from <= to;
  const params = new URLSearchParams({ userId, from, to, ...(categoryId ? { categoryId } : {}), ...(excludeId ? { excludeId } : {}) });
  const query = useQuery({ queryKey: ["absences", "impact", params.toString()], queryFn: () => json<Impact>("/api/absences/impact?" + params), enabled: valid });
  if (!valid) return null;
  if (query.error) return <ErrorMessage error={query.error} />;
  if (!query.data) return <p className="text-sm text-muted-foreground">Prüfe Besetzung …</p>;
  const d = query.data, row = "flex items-start gap-2";
  return (
    <ul className="space-y-1.5 rounded-[var(--radius)] border bg-muted/40 p-3 text-[13px]" aria-live="polite">
      {d.shortages.map((s, i) => s.left < s.need
        ? <li key={i} className={row}><AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-destructive" /><span><strong>{s.label}:</strong> {s.left === 0 ? "niemand mehr da" : `nur noch ${s.left} da`}, gebraucht {s.need === 1 ? "wird 1" : `werden ${s.need}`} ({span(s.from, s.to)})</span></li>
        : <li key={i} className={row}><AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warn" /><span><strong>{s.label}:</strong> genau {s.left} übrig, es darf niemand mehr ausfallen ({span(s.from, s.to)})</span></li>)}
      {d.overlaps.map((o, i) => <li key={i} className={row}><AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warn" /><span>Überschneidet sich mit „{o.name}“ ({span(o.from, o.to)}, {o.pending ? "beantragt" : "genehmigt"}).{o.note ? " " + o.note : ""}</span></li>)}
      {d.shifts.length > 0 && <li className={row}><AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warn" /><span>Schon eingeteilt am {d.shifts.slice(0, 6).map((s) => day(s.date)).join(", ")}{d.shifts.length > 6 ? ` und ${d.shifts.length - 6} weitere` : ""} – dafür braucht es Ersatz.</span></li>}
      {d.blocked.map((b, i) => <li key={i} className={row}><CalendarOff className="mt-0.5 size-3.5 shrink-0 text-warn" /><span>Urlaubssperre „{b.name}“ ({span(b.from, b.to)})</span></li>)}
      {d.others.length > 0 && <li className={row}><Info className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" /><span>Ebenfalls weg: {d.others.map((o) => `${o.name} (${span(o.from, o.to)}${o.pending ? ", beantragt" : ""})`).join(", ")}</span></li>}
      {d.vacation?.map((v) => <li key={v.year} className={row}><Umbrella className={"mt-0.5 size-3.5 shrink-0 " + (v.after < 0 ? "text-destructive" : "text-muted-foreground")} /><span>{number(v.days)} {v.days === 1 ? "Urlaubstag" : "Urlaubstage"} {v.year}, danach {v.after < 0 ? <strong>{number(-v.after)} zu viel</strong> : `noch ${number(v.after)} übrig`}</span></li>)}
      {d.decides && !d.shortages.length && !d.shifts.length && !d.blocked.length && <li className={row}><Info className="mt-0.5 size-3.5 shrink-0 text-ok" /><span>Die Mindestbesetzung ist auch ohne diese Person möglich.</span></li>}
    </ul>
  );
}
