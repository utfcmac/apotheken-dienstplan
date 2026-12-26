"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { useSprungmarke } from "@/components/layout/sprungmarke";
import { berlinDate } from "@/lib/berlin";
import { cn } from "@/lib/utils";
import { dateLabel, ErrorMessage, json, useAction } from "./client";

type Entry = { id: string; date: string; minutes: number; reason: string; status: "PENDING" | "APPROVED" | "DECLINED" };
type Own = { enabled: boolean; start: string; direct: boolean; entries: (Entry & { canDecide: boolean; canWithdraw: boolean })[] };
type Pending = { enabled: boolean; entries: (Entry & { user: { firstName: string; lastName: string } })[] };

const STATUS = { PENDING: "Wartet auf Genehmigung", APPROVED: "Genehmigt", DECLINED: "Abgelehnt" };
/** 90 wird zu "+1:30 Std.". */
export const signedDuration = (minutes: number) => `${minutes < 0 ? "−" : "+"}${Math.floor(Math.abs(minutes) / 60)}:${String(Math.abs(minutes) % 60).padStart(2, "0")} Std.`;
const fullDate = (date: string) => dateLabel(date) + date.slice(0, 4);

function Decide({ id, action }: { id: string; action: ReturnType<typeof useAction> }) {
  const send = (status: "APPROVED" | "DECLINED", message: string) => action.mutate({ url: "/api/balance-entries/" + id, method: "PATCH", data: { status }, message });
  return <div className="flex flex-wrap gap-2"><Button size="sm" disabled={action.isPending} onClick={() => send("APPROVED", "Stunden genehmigt")}>Genehmigen</Button><ConfirmDialog title="Stunden ablehnen?" description="Die Person bekommt eine Nachricht. Ihr Stundenkonto bleibt, wie es ist." confirmLabel="Ablehnen" disabled={action.isPending} onConfirm={() => send("DECLINED", "Stunden abgelehnt")}><Button size="sm" variant="outline" disabled={action.isPending}>Ablehnen</Button></ConfirmDialog></div>;
}

/**
 * Ueber- und Minusstunden einer Person. Erscheint nur, wenn der Dienstplan als
 * geleistet gilt; sonst stecken Ueberstunden schon in den erfassten Zeiten.
 */
export function HourEntries({ memberId, className }: { memberId: string; className?: string }) {
  const query = useQuery({ queryKey: ["balance-entries", memberId], queryFn: () => json<Own>("/api/balance-entries?memberId=" + memberId) });
  const action = useAction(), [open, setOpen] = useState(false), [all, setAll] = useState(false), data = query.data, marke = useSprungmarke();
  if (query.error) return <ErrorMessage error={query.error} />;
  if (!data?.enabled) return null;
  const save = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget), minutes = Number(f.get("hours") || 0) * 60 + Number(f.get("minutes") || 0);
    action.mutateAsync({ url: "/api/balance-entries", data: { memberId, date: f.get("date"), minutes: f.get("kind") === "minus" ? -minutes : minutes, reason: f.get("reason") }, message: data.direct ? "Stunden eingetragen" : "Meldung gesendet" }).then(() => setOpen(false)).catch(() => {});
  };
  const early = data.start > berlinDate();
  const shown = all || data.entries.slice(5).some((e) => marke === "stunden-" + e.id) ? data.entries : data.entries.slice(0, 5);
  return (
    <div className={cn("space-y-3 p-4 text-sm", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h3 className="text-[14px] font-semibold tracking-[-0.02em]">Über- und Minusstunden</h3><p className="text-[12.5px] text-muted-foreground">{data.direct ? "Einträge ändern das Stundenkonto sofort." : "Zählen für das Stundenkonto, sobald sie genehmigt sind."}</p></div>
        <Button size="sm" variant="outline" onClick={() => setOpen(!open)}>{open ? "Abbrechen" : data.direct ? "Stunden eintragen" : "Stundenabweichung melden"}</Button>
      </div>
      {open && early && <p>Das Stundenkonto beginnt erst am {fullDate(data.start)}.</p>}
      {open && !early && (
        <Card className="p-4"><form className="grid gap-4 sm:grid-cols-2" onSubmit={save}>
          <fieldset className="flex flex-wrap gap-x-5 gap-y-2 sm:col-span-2"><legend className="sr-only">Art</legend>
            <label className="flex items-center gap-2"><input type="radio" name="kind" value="plus" defaultChecked />Länger gearbeitet</label>
            <label className="flex items-center gap-2"><input type="radio" name="kind" value="minus" />{data.direct ? "Kürzer gearbeitet oder ausgezahlt" : "Kürzer gearbeitet"}</label>
          </fieldset>
          <label>Tag<Input name="date" type="date" defaultValue={berlinDate()} min={data.start} max={berlinDate()} required /></label>
          <div className="grid grid-cols-2 gap-3"><label>Stunden<Input name="hours" type="number" inputMode="numeric" min={0} max={data.direct ? 1000 : 24} defaultValue={0} required /></label><label>Minuten<Input name="minutes" type="number" inputMode="numeric" min={0} max={59} defaultValue={0} required /></label></div>
          <label className="sm:col-span-2">Grund<Input name="reason" minLength={3} maxLength={500} placeholder="z. B. Lieferung kam später" required /></label>
          <div><Button disabled={action.isPending}>{data.direct ? "Eintragen" : "Zur Genehmigung senden"}</Button></div>
        </form></Card>
      )}
      {!data.entries.length ? <p className="text-muted-foreground">Noch keine Einträge.</p> : (
        <ul className="divide-y divide-[var(--linie-fein)]">
          {shown.map((e) => (
            <li key={e.id} data-ziel={"stunden-" + e.id} className="space-y-2 py-2.5 [--ziel-abstand:6px]">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <p className="tabular"><span className="font-semibold">{signedDuration(e.minutes)}</span> · {fullDate(e.date)}</p>
                <p className={cn("text-[12.5px]", e.status === "APPROVED" ? "text-ok" : e.status === "DECLINED" ? "text-destructive" : "text-muted-foreground")}>{STATUS[e.status]}{e.status === "APPROVED" && e.date === berlinDate() ? " · zählt ab morgen" : ""}</p>
              </div>
              <p className="break-words text-muted-foreground">{e.reason}</p>
              {e.canDecide ? <Decide id={e.id} action={action} /> : e.canWithdraw && <Button size="sm" variant="outline" disabled={action.isPending} onClick={() => action.mutate({ url: "/api/balance-entries/" + e.id, method: "DELETE", message: "Meldung zurückgezogen" })}>Zurückziehen</Button>}
            </li>
          ))}
        </ul>
      )}
      {data.entries.length > 5 && <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>{all ? "Weniger zeigen" : `Alle ${data.entries.length} zeigen`}</Button>}
    </div>
  );
}

/** Offene Meldungen aller Personen, ueber die man entscheiden darf. */
export function PendingHours() {
  const query = useQuery({ queryKey: ["balance-entries"], queryFn: () => json<Pending>("/api/balance-entries") }), action = useAction();
  if (query.error) return <ErrorMessage error={query.error} />;
  if (!query.data?.enabled) return null;
  return (
    <Card className="p-4"><h3 className="text-[14px] font-semibold tracking-[-0.02em]">Über- und Minusstunden</h3>
      {!query.data.entries.length ? <p className="text-sm text-muted-foreground">Keine offenen Meldungen.</p> : query.data.entries.map((e) => (
        <div key={e.id} data-ziel={"stunden-" + e.id} className="space-y-2 border-t py-3 [--ziel-abstand:6px]">
          <p className="font-medium">{e.user.firstName} {e.user.lastName} · <span className="tabular">{signedDuration(e.minutes)}</span></p>
          <p className="break-words text-sm">{fullDate(e.date)} · {e.reason}</p>
          <Decide id={e.id} action={action} />
        </div>
      ))}
    </Card>
  );
}
