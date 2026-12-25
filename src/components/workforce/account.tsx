"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ErrorMessage, json, useAction } from "./client";
import { HourEntries } from "./hours";
import { DayPicker, WEEKDAYS } from "./branch-rules";

type Account = {
  year: number;
  hours: { balanceMinutes: number | null; until: string | null; start: string; startMinutes: number };
  vacation: { days: number; carryOver: number; taken: number; requested: number; remaining: number } | null;
  contract: { hoursPerWeek: number; workDays: number[] };
  contracts: { validFrom: string; hoursPerWeek: number; workDays: number[] }[];
};
const number = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 2 });
const day = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
export const signedHours = (minutes: number) => (minutes > 0 ? "+" : minutes < 0 ? "−" : "") + number(Math.abs(minutes) / 60) + " Std.";
const days = (list: number[]) => list.map((d) => WEEKDAYS[d - 1]).join(", ");
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Berlin" });

function Wert({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return <div className="p-4"><p className="app-label">{label}</p><p className="app-kennzahl mt-1.5 text-[22px]">{value}</p>{hint && <p className="mt-1.5 text-[12.5px] text-muted-foreground">{hint}</p>}</div>;
}

/** Stunden- und Urlaubskonto. Bearbeiten nur mit Recht auf Stammdaten. */
export function AccountPanel({ memberId, editable = false }: { memberId: string; editable?: boolean }) {
  const [year, setYear] = useState(() => Number(today().slice(0, 4)));
  const [form, setForm] = useState<"" | "konto" | "vertrag">("");
  const [workDays, setWorkDays] = useState<number[]>([]);
  const query = useQuery({ queryKey: ["account", memberId, year], queryFn: () => json<Account>(`/api/employees/${memberId}/account?year=${year}`) });
  const action = useAction(), a = query.data;
  if (query.error) return editable ? <ErrorMessage error={query.error} /> : null;
  if (!a) return null;
  const v = a.vacation;
  const save = (e: React.FormEvent<HTMLFormElement>, build: (f: FormData) => { url: string; method: string; data: unknown; message: string }) => {
    e.preventDefault();
    action.mutateAsync(build(new FormData(e.currentTarget))).then(() => setForm("")).catch(() => {});
  };
  return (
    <section className="app-panel overflow-hidden">
      <div className="app-panel-kopf flex flex-wrap items-center gap-2 border-b px-4 py-2.5">
        <h2 className="flex-1 text-[15px] font-semibold tracking-[-0.02em]">Stunden- und Urlaubskonto</h2>
        <Button size="sm" variant="ghost" aria-label="Vorjahr" onClick={() => setYear(year - 1)}>‹</Button><span className="tabular text-sm">{year}</span><Button size="sm" variant="ghost" aria-label="Folgejahr" onClick={() => setYear(year + 1)}>›</Button>
      </div>
      <div className="grid divide-y sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <Wert label="Stundenkonto" value={a.hours.balanceMinutes === null ? "–" : signedHours(a.hours.balanceMinutes)} hint={a.hours.until && a.hours.until >= a.hours.start ? `Stand ${day(a.hours.until)}, seit ${day(a.hours.start)}` : `Beginnt am ${day(a.hours.start)}`} />
        <Wert label="Resturlaub" value={v ? number(v.remaining) + " Tage" : "–"} hint={v ? `${number(v.days)} Anspruch${v.carryOver ? ` + ${number(v.carryOver)} Übertrag` : ""} · ${v.taken} genehmigt${v.requested ? ` · ${v.requested} beantragt` : ""}` : "Kein Urlaubsanspruch hinterlegt"} />
        <Wert label="Vertragszeit" value={number(a.contract.hoursPerWeek) + " Std./Woche"} hint={days(a.contract.workDays)} />
      </div>
      <HourEntries memberId={memberId} className="border-t" />
      {editable && (
        <div className="space-y-4 border-t p-4">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => { setWorkDays(a.contract.workDays); setForm(form === "vertrag" ? "" : "vertrag"); }}>Vertragszeit ändern</Button>
            <Button size="sm" variant="outline" onClick={() => setForm(form === "konto" ? "" : "konto")}>Konten einrichten</Button>
          </div>
          {form === "vertrag" && (
            <Card className="p-4"><form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => save(e, (f) => ({ url: `/api/employees/${memberId}/contracts`, method: "POST", data: { validFrom: f.get("validFrom"), hoursPerWeek: Number(f.get("hours")), workDays }, message: "Vertragszeit gespeichert" }))}>
              <label>Gültig ab<Input name="validFrom" type="date" defaultValue={today()} required /></label>
              <label>Stunden pro Woche<Input name="hours" type="number" min={0} max={80} step={0.25} defaultValue={a.contract.hoursPerWeek} required /></label>
              <div className="sm:col-span-2"><p className="mb-1">Arbeitstage</p><DayPicker value={workDays} onChange={setWorkDays} /><p className="mt-1 text-sm text-muted-foreground">Die Wochenstunden verteilen sich gleichmäßig auf diese Tage. Davor liegende Zeiträume ändern sich nicht.</p></div>
              <div><Button disabled={action.isPending || !workDays.length}>Speichern</Button></div>
            </form></Card>
          )}
          {form === "konto" && (
            <Card className="p-4"><form key={year} className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => save(e, (f) => ({ url: `/api/employees/${memberId}/account?year=${year}`, method: "PUT", data: { balanceStart: f.get("start"), balanceStartMinutes: Math.round(Number(f.get("startHours")) * 60), vacationDays: f.get("vacation") === "" ? null : Number(f.get("vacation")), carryOver: Number(f.get("carry")) }, message: "Konten gespeichert" }))}>
              <label>Stundenkonto beginnt am<Input name="start" type="date" defaultValue={a.hours.start} required /></label>
              <label>Anfangsstand in Stunden<Input name="startHours" type="number" step={0.01} defaultValue={a.hours.startMinutes / 60} required /></label>
              <label>Urlaubsanspruch pro Jahr (Arbeitstage)<Input name="vacation" type="number" min={0} max={100} step={0.5} defaultValue={v?.days ?? ""} /></label>
              <label>Resturlaub aus {year - 1}<Input name="carry" type="number" min={-100} max={100} step={0.5} defaultValue={v?.carryOver ?? 0} required /></label>
              <div><Button disabled={action.isPending}>Speichern</Button></div>
            </form></Card>
          )}
          {a.contracts.length > 1 && (
            <div className="text-sm"><p className="font-medium">Verlauf der Vertragszeit</p><ul className="text-muted-foreground">{a.contracts.map((c) => <li key={c.validFrom}>{c.validFrom === "1970-01-01" ? "Anfangs" : "Ab " + day(c.validFrom)}: {number(c.hoursPerWeek)} Std. ({days(c.workDays)})</li>)}</ul></div>
          )}
        </div>
      )}
    </section>
  );
}

/** Eigenes Konto der angemeldeten Person. */
export function OwnAccount() {
  const me = useQuery({ queryKey: ["current-member"], queryFn: () => json<{ id: string }>("/api/me") });
  return me.data ? <AccountPanel memberId={me.data.id} /> : null;
}
