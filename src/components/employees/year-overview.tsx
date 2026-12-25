"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorMessage, json } from "@/components/workforce/client";
import type { FerienAnzeige } from "@/lib/schulferien";
import { AbsenceForm, type AbsenceData, type EmployeeOption } from "./absence-form";

type Overview = {
  year: number; holidays: string[];
  blocked: { id: string; name: string; from: string; to: string }[];
  schulferien: FerienAnzeige;
  people: { userId: string; name: string; position: string | null; vacation: { total: number; taken: number; requested: number; remaining: number } | null; absences: { id: string; from: string; to: string; pending: boolean; name: string; color: string }[] }[];
};
const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const DAY = 86_400_000;
const label = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" });
const number = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });

/** Jahr auf einen Blick: eine Zeile je Person, Balken je Abwesenheit. */
export function YearOverview() {
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [editing, setEditing] = useState<AbsenceData | null>(null), [form, setForm] = useState<{ from: string } | null>(null);
  const query = useQuery({ queryKey: ["absences", "overview", year], queryFn: () => json<Overview>("/api/absences/overview?year=" + year) });
  const list = useQuery({ queryKey: ["absences", "year", year], queryFn: () => json<{ absences: AbsenceData[]; people: EmployeeOption[] }>("/api/absences?year=" + year) });
  const start = Date.UTC(year, 0, 1), total = (Date.UTC(year + 1, 0, 1) - start) / DAY;
  const at = (d: string) => (Date.parse(d) - start) / DAY;
  const box = (from: string, to: string) => { const a = Math.max(0, at(from)), b = Math.min(total, at(to) + 1); return { left: (a / total) * 100 + "%", width: ((b - a) / total) * 100 + "%" }; };
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Berlin" });
  const d = query.data;

  const background = d && (
    <>
      {MONTHS.map((m, i) => <span key={m} className="absolute inset-y-0 border-l border-[var(--linie-fein)]" style={{ left: ((Date.UTC(year, i, 1) - start) / DAY / total) * 100 + "%" }} />)}
      {/* Durchscheinend uebereinander: je mehr Laender Ferien haben, desto dunkler. */}
      {d.schulferien.ferien.map((p) => <span key={p.id} className="absolute inset-y-0 bg-foreground/[0.045]" style={box(p.from, p.to)} />)}
      {d.blocked.map((p) => <span key={p.id} title={`${p.name} (${label(p.from)}–${label(p.to)})`} className="absolute inset-y-0 bg-warn/20" style={box(p.from, p.to)} />)}
      {d.holidays.map((h) => <span key={h} className="absolute inset-y-0 bg-foreground/15" style={box(h, h)} />)}
      {today.startsWith(year + "-") && <span className="absolute inset-y-0 w-px bg-primary" style={{ left: (at(today) / total) * 100 + "%" }} />}
    </>
  );
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[22px] leading-none font-[560] tracking-[-0.03em]">Jahresübersicht</h1>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon-sm" aria-label="Vorjahr" onClick={() => setYear(year - 1)}><ChevronLeft className="size-4" /></Button>
          <span className="tabular min-w-12 text-center font-semibold">{year}</span>
          <Button variant="outline" size="icon-sm" aria-label="Folgejahr" onClick={() => setYear(year + 1)}><ChevronRight className="size-4" /></Button>
          <Button size="sm" onClick={() => setForm({ from: today })}>{(list.data?.people.length ?? 0) > 1 ? "Abwesenheit eintragen" : "Abwesenheit beantragen"}</Button>
        </div>
      </div>
      <ErrorMessage error={query.error} />
      {d && (
        <div className="app-panel overflow-x-auto">
          <div className="min-w-[900px]">
            <div className="app-panel-kopf flex border-b text-[12px] text-muted-foreground">
              <div className="w-44 shrink-0 px-3 py-2">Person</div>
              <div className="relative h-8 flex-1">{MONTHS.map((m, i) => <span key={m} className="absolute top-2 pl-1" style={{ left: ((Date.UTC(year, i, 1) - start) / DAY / total) * 100 + "%" }}>{m}</span>)}</div>
              <div className="w-32 shrink-0 px-3 py-2 text-right">Resturlaub</div>
            </div>
            {d.schulferien.laender.map((land) => {
              const ferien = d.schulferien.ferien.filter((f) => f.region === land.code);
              return (
                <div key={land.name} data-ferien={land.code ?? ""} className="app-panel-kopf flex items-center text-[11.5px] text-muted-foreground">
                  <div className="w-44 shrink-0 truncate px-3 py-[3px]">{land.code && <span className="mr-1.5 inline-block w-5 font-semibold text-foreground">{land.code}</span>}{land.name}</div>
                  <div className="relative h-4 flex-1">
                    {ferien.map((f) => {
                      const text = `${land.name}: ${f.name}, ${label(f.from)}–${label(f.to)}`;
                      return <span key={f.id} role="img" aria-label={text} title={text} className="absolute inset-y-0 min-w-[3px] overflow-hidden rounded-[2px] bg-foreground/20 text-center text-[10px] leading-4 font-semibold text-foreground" style={box(f.from, f.to)}>{Math.min(total, at(f.to) + 1) - Math.max(0, at(f.from)) >= 10 ? land.code : null}</span>;
                    })}
                    {!ferien.length && <span className="absolute inset-y-0 leading-4">keine Ferientermine für {year} hinterlegt</span>}
                  </div>
                  <div className="w-32 shrink-0" />
                </div>
              );
            })}
            {d.schulferien.laender.length > 0 && <div className="border-b" />}
            {d.people.map((p) => (
              <div key={p.userId} className="flex border-b border-[var(--linie-fein)] last:border-b-0">
                <div className="w-44 shrink-0 px-3 py-1.5"><p className="truncate text-[13px] font-medium">{p.name}</p><p className="truncate text-[11.5px] text-muted-foreground">{p.position}</p></div>
                <div className="relative flex-1">
                  {background}
                  {p.absences.map((x) => (
                    <button key={x.id} type="button" aria-label={`${p.name}: ${x.name}, ${label(x.from)} bis ${label(x.to)}${x.pending ? ", beantragt" : ""}`} title={`${x.name} ${label(x.from)}–${label(x.to)}${x.pending ? " (beantragt)" : ""}`}
                      onClick={() => setEditing(list.data?.absences.find((y) => y.id === x.id) ?? null)}
                      className="absolute top-1/2 h-5 min-w-1 -translate-y-1/2 rounded-[3px] hover:ring-2 hover:ring-ring"
                      style={{ ...box(x.from, x.to), ...(x.pending ? { border: "1.5px dashed " + x.color, background: "color-mix(in srgb, " + x.color + " 25%, transparent)" } : { background: x.color }) }} />
                  ))}
                </div>
                <div className="tabular w-32 shrink-0 px-3 py-1.5 text-right text-[13px]">{p.vacation ? <><span className={p.vacation.remaining < 0 ? "font-semibold text-destructive" : "font-semibold"}>{number(p.vacation.remaining)}</span> von {number(p.vacation.total)}{p.vacation.requested > 0 && <span className="block text-[11.5px] text-muted-foreground">{number(p.vacation.requested)} beantragt</span>}</> : "–"}</div>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-[12.5px] text-muted-foreground">
        {d && d.schulferien.laender.length > 0 && <span><span className="mr-1.5 inline-block size-3 rounded-sm bg-foreground/10 align-[-1px]" />Schulferien{d.schulferien.laender.length > 1 && ", dunkler = in mehreren Ländern"}</span>}
        <span><span className="mr-1.5 inline-block size-3 rounded-sm bg-warn/25 align-[-1px]" />Urlaubssperre</span>
        <span><span className="mr-1.5 inline-block size-3 rounded-sm bg-foreground/20 align-[-1px]" />Feiertag</span>
        <span><span className="mr-1.5 inline-block size-3 rounded-sm border border-dashed border-foreground align-[-1px]" />beantragt</span>
      </div>
      <AbsenceForm open={!!form || !!editing} onOpenChange={(v) => { if (!v) { setForm(null); setEditing(null); } }} absence={editing} employees={list.data?.people} defaultDateFrom={form?.from} defaultDateTo={form?.from} />
    </section>
  );
}
