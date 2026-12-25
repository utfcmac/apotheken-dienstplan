"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DEFAULT_OPENING_HOURS, PHARMACY_QUALIFICATIONS } from "@/lib/defaults";
import type { OpeningHours } from "@/lib/checks";
import { cn } from "@/lib/utils";

export const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
export type RuleDraft = { qualification: string | null; minCount: number; days: number[]; timeFrom: string | null; timeTo: string | null };
export const newRule = (): RuleDraft => ({ qualification: "Apotheker", minCount: 1, days: [1, 2, 3, 4, 5, 6, 7], timeFrom: null, timeTo: null });

export function DayPicker({ value, onChange, disabled }: { value: number[]; onChange: (days: number[]) => void; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap gap-1">
      {WEEKDAYS.map((name, i) => {
        const active = value.includes(i + 1);
        return (
          <button key={name} type="button" disabled={disabled} aria-pressed={active} onClick={() => onChange(active ? value.filter((d) => d !== i + 1) : [...value, i + 1].sort())}
            className={cn("h-8 w-9 rounded-[var(--radius)] border text-[12.5px] disabled:opacity-60", active ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-muted")}>
            {name}
          </button>
        );
      })}
    </div>
  );
}

/** Bis zu zwei Zeitraeume je Tag, damit eine Mittagspause möglich ist. */
export function OpeningHoursEditor({ value, onChange }: { value: OpeningHours; onChange: (v: OpeningHours) => void }) {
  const set = (day: string, spans: [string, string][]) => { const next = { ...value }; if (spans.length) next[day] = spans; else delete next[day]; onChange(next); };
  return (
    <fieldset className="space-y-2 sm:col-span-2">
      <legend className="mb-1 font-medium">Öffnungszeiten</legend>
      {WEEKDAYS.map((name, i) => {
        const day = String(i + 1), spans = value[day] ?? [];
        return (
          <div key={day} className="flex flex-wrap items-center gap-2 text-sm">
            <label className="flex w-16 items-center gap-2"><input type="checkbox" checked={spans.length > 0} onChange={(e) => set(day, e.target.checked ? DEFAULT_OPENING_HOURS[day] ?? [["10:00", "14:00"]] : [])} />{name}</label>
            {spans.map(([from, to], n) => (
              <span key={n} className="flex items-center gap-1">
                <Input aria-label={name + " von"} type="time" className="w-28" value={from} required onChange={(e) => set(day, spans.map((s, k) => (k === n ? [e.target.value, s[1]] : s)))} />–
                <Input aria-label={name + " bis"} type="time" className="w-28" value={to} required onChange={(e) => set(day, spans.map((s, k) => (k === n ? [s[0], e.target.value] : s)))} />
                {n > 0 && <Button type="button" size="icon-sm" variant="ghost" aria-label="Zeitraum entfernen" onClick={() => set(day, spans.filter((_, k) => k !== n))}><Trash2 className="size-3.5" /></Button>}
              </span>
            ))}
            {spans.length === 0 && <span className="text-muted-foreground">geschlossen</span>}
            {spans.length === 1 && <Button type="button" size="sm" variant="ghost" onClick={() => set(day, [[spans[0][0], "13:00"], ["14:00", spans[0][1] > "14:00" ? spans[0][1] : "18:00"]])}>+ Mittagspause</Button>}
          </div>
        );
      })}
    </fieldset>
  );
}

export function StaffingRulesEditor({ value, onChange }: { value: RuleDraft[]; onChange: (v: RuleDraft[]) => void }) {
  const patch = (i: number, p: Partial<RuleDraft>) => onChange(value.map((r, k) => (k === i ? { ...r, ...p } : r)));
  return (
    <fieldset className="space-y-3 sm:col-span-2">
      <legend className="font-medium">Mindestbesetzung</legend>
      <p className="text-sm text-muted-foreground">Der Plan warnt, wenn eine Regel während der Öffnungszeit nicht erfüllt ist. Gleichwertige Qualifikationen mit Komma trennen.</p>
      <datalist id="qualifikationen">{PHARMACY_QUALIFICATIONS.map((q) => <option key={q} value={q} />)}</datalist>
      {value.map((r, i) => (
        <div key={i} className="flex flex-wrap items-end gap-3 rounded-[var(--radius)] border p-3 text-sm">
          <label className="block">Mindestens<Input type="number" min={1} max={50} className="block w-20" value={r.minCount} onChange={(e) => patch(i, { minCount: Number(e.target.value) })} required /></label>
          <label className="min-w-40 flex-1">Qualifikation (leer = alle)<Input list="qualifikationen" value={r.qualification ?? ""} onChange={(e) => patch(i, { qualification: e.target.value })} maxLength={200} /></label>
          <label>Von (optional)<Input type="time" className="block w-28" value={r.timeFrom ?? ""} onChange={(e) => patch(i, { timeFrom: e.target.value || null })} /></label>
          <label>Bis (optional)<Input type="time" className="block w-28" value={r.timeTo ?? ""} onChange={(e) => patch(i, { timeTo: e.target.value || null })} /></label>
          <DayPicker value={r.days} onChange={(days) => patch(i, { days })} />
          <Button type="button" size="icon-sm" variant="ghost" aria-label="Regel entfernen" onClick={() => onChange(value.filter((_, k) => k !== i))}><Trash2 className="size-4" /></Button>
        </div>
      ))}
      <Button type="button" size="sm" variant="outline" onClick={() => onChange([...value, newRule()])}><Plus className="size-3.5" />Regel hinzufügen</Button>
    </fieldset>
  );
}
