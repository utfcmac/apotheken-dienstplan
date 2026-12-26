"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CalendarRange, Check, UserRoundSearch, X } from "lucide-react";
import { toast } from "sonner";
import { AbsenceForm, type EmployeeOption } from "@/components/employees/absence-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { stepInText, swapText, type CallContact } from "@/lib/contacts";
import { useCurrentMember } from "@/lib/hooks/use-current-member";
import { cn } from "@/lib/utils";
import { signedHours } from "./account";
import { dateLabel, ErrorMessage, json, useAction } from "./client";
import { ContactLinks } from "./contact-links";
import { Details, ReplacementForAll } from "./replacement-all";

type Offer = { id: string; state: "OPEN" | "ACCEPTED" | "DECLINED" | "CLOSED"; name: string };
type Outage = { shiftId: string; date: string; shiftFrom: string; shiftTo: string; title: string | null; isPublic: boolean; branch: { name: string }; requiredQualifications: string[]; absent: string[]; absentIds: string[]; offers: Offer[] };
type Candidate = { userId: string; name: string; position: string | null; dayOff: boolean; warnings: string[]; plannedMinutes: number; balanceMinutes: number | null; offer: Offer["state"] | null; away: string | null; contact: CallContact | null };
/** Geht auch mit Zusage nicht; der Grund steht dabei. */
type Blocked = { userId: string; name: string; position: string | null; reason: string; absent: boolean; contact: CallContact | null };

const STATES: Record<Offer["state"], string> = { OPEN: "gefragt", ACCEPTED: "zugesagt", DECLINED: "abgesagt", CLOSED: "nicht mehr nötig" };

const absentText = (o: Outage) => o.absent.join(", ") + (o.absent.length > 1 ? " fallen aus" : " fällt aus");

/** Ausfälle nach Person, in der Reihenfolge der ersten betroffenen Schicht. */
function byPerson(list: Outage[]) {
  const groups = new Map<string, Outage[]>();
  for (const o of list) { const key = o.absentIds.join(); groups.set(key, [...(groups.get(key) ?? []), o]); }
  return [...groups];
}

/** Ausfaelle der naechsten vier Wochen - erscheint nur, wer planen darf. */
export function Outages() {
  const query = useQuery({ queryKey: ["dashboard", "outages"], queryFn: () => json<{ outages: Outage[] }>("/api/outages") });
  const people = useQuery({ queryKey: ["absences", "people"], queryFn: () => json<{ canManage: boolean; people: EmployeeOption[] }>("/api/absences?status=PENDING") });
  const [shiftId, setShiftId] = useState(""), [many, setMany] = useState<Outage[] | null>(null), [form, setForm] = useState(false);
  const list = query.data?.outages ?? [], canReport = (people.data?.people.length ?? 0) > 1;
  if (query.error) return <ErrorMessage error={query.error} />;
  if (!list.length && !canReport) return null;
  return (
    <section id="ausfaelle" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[17px] font-semibold tracking-[-0.02em]">Ausfälle{list.length ? ` (${list.length})` : ""}</h2>
        {canReport && <Button size="sm" variant="outline" onClick={() => setForm(true)}>Ausfall eintragen</Button>}
      </div>
      {list.length ? (
        <div className="space-y-3">
          {byPerson(list).map(([key, shifts]) => <OutageGroup key={key} shifts={shifts} onAll={() => setMany(shifts)} onOne={setShiftId} />)}
        </div>
      ) : <p className="text-[13px] text-muted-foreground">In den nächsten vier Wochen fällt niemand aus, der eingeteilt ist.</p>}
      {many && <ReplacementForAll shiftIds={many.map((o) => o.shiftId)} name={many[0].absent.join(", ")} onClose={() => setMany(null)} />}
      {shiftId && <ReplacementDialog shiftId={shiftId} onClose={() => setShiftId("")} />}
      <AbsenceForm open={form} onOpenChange={setForm} employees={people.data?.people} title="Ausfall eintragen" defaultUserId="" />
    </section>
  );
}

/** Ausfall einer Person; bei mehreren Schichten mit gemeinsamer Suche und gekuerzter Liste. */
function OutageGroup({ shifts, onAll, onOne }: { shifts: Outage[]; onAll: () => void; onOne: (shiftId: string) => void }) {
  const [open, setOpen] = useState(false);
  const many = shifts.length > 1, shown = open || shifts.length <= 5 ? shifts : shifts.slice(0, 4);
  return (
    <div className="app-panel overflow-hidden">
      {many && (
        <div className="app-panel-kopf flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2.5">
          <p className="min-w-0 flex-1 basis-52 text-[14px] font-semibold">{absentText(shifts[0])} <span className="tabular font-normal text-muted-foreground">· {shifts.length} Schichten, {dateLabel(shifts[0].date)} bis {dateLabel(shifts[shifts.length - 1].date)}</span></p>
          <Button size="sm" onClick={onAll}><CalendarRange className="size-3.5" />Ersatz für alle suchen</Button>
        </div>
      )}
      <ul className="divide-y divide-[var(--linie-fein)]">
        {shown.map((o) => {
          const waiting = o.offers.filter((x) => x.state === "OPEN").length, no = o.offers.filter((x) => x.state === "DECLINED").length;
          return (
            <li key={o.shiftId} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <AlertTriangle className="size-4 shrink-0 text-destructive" />
              <div className="min-w-0 flex-1 basis-[calc(100%-2.5rem)] sm:basis-0">
                <p className="tabular text-[14px] font-medium">{dateLabel(o.date)} · {o.shiftFrom}–{o.shiftTo} · {o.branch.name}{o.title ? " · " + o.title : ""}</p>
                <p className="text-[13px] text-muted-foreground"><Details declined={no} parts={[!many && absentText(o), o.requiredQualifications.length && "verlangt: " + o.requiredQualifications.join(", "), !o.isPublic && "Entwurf", waiting && `${waiting} gefragt`]} /></p>
              </div>
              <Button size="sm" className="ml-7 sm:ml-0" variant={many ? "outline" : "default"} onClick={() => onOne(o.shiftId)}><UserRoundSearch className="size-3.5" />Ersatz suchen</Button>
            </li>
          );
        })}
      </ul>
      {shown.length < shifts.length && <button type="button" className="w-full border-t px-4 py-2.5 text-left text-[13px] font-medium text-primary hover:bg-[var(--flaeche-kopf)]" onClick={() => setOpen(true)}>{shifts.length - shown.length} weitere anzeigen</button>}
    </div>
  );
}

type Search = { isPublic: boolean; open: boolean; text: string; candidates: Candidate[]; away: Candidate[]; blocked: Blocked[] };

export function ReplacementDialog({ shiftId, onClose }: { shiftId: string; onClose: () => void }) {
  const query = useQuery({ queryKey: ["schedule", "replacements", shiftId], queryFn: () => json<Search>(`/api/shifts/${shiftId}/replacements`) });
  const client = useQueryClient(), me = useCurrentMember().data?.user;
  const [chosen, setChosen] = useState<Set<string>>(new Set()), [busy, setBusy] = useState(false);
  const data = query.data, list = data?.candidates ?? [], away = data?.away ?? [], blocked = data?.blocked ?? [];
  async function send(body: unknown, done: (count: number) => string, close: boolean) {
    setBusy(true);
    try {
      const { count } = await json<{ count: number }>(`/api/shifts/${shiftId}/replacements`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      toast.success(done(count));
      setChosen(new Set());
      client.invalidateQueries();
      if (close) onClose();
    } catch (error) { toast.error((error as Error).message); } finally { setBusy(false); }
  }
  const sender = me ? me.firstName + " " + me.lastName : "";
  const row = (c: Candidate) => (
    <CandidateRow key={c.userId} person={c} text={stepInText(c.contact?.firstName ?? "", [data?.text ?? ""], sender)} askable={!!data?.isPublic && c.offer !== "OPEN" && c.offer !== "DECLINED"} chosen={chosen.has(c.userId)} onToggle={() => setChosen((old) => { const next = new Set(old); if (!next.delete(c.userId)) next.add(c.userId); return next; })}>
      {c.away
        ? <Button size="sm" variant="outline" disabled={busy} title="Hat am Telefon, per Nachricht oder persönlich zugesagt" onClick={() => send({ mode: "agreed", userId: c.userId }, () => c.name + " springt ein", true)}>Hat zugesagt</Button>
        : <Button size="sm" variant="outline" disabled={busy} onClick={() => send({ mode: "assign", userId: c.userId }, () => c.name + " ist eingeteilt", true)}>Einteilen</Button>}
    </CandidateRow>
  );
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Wer kann diese Schicht übernehmen?</DialogTitle>
          <DialogDescription>{data ? data.text + ". " : ""}Gefragte Personen bekommen eine Nachricht. Die erste Zusage wird automatisch eingeteilt.</DialogDescription>
        </DialogHeader>
        <ErrorMessage error={query.error} />
        {query.isPending && <p className="text-sm">Lädt …</p>}
        {data && !data.open && <p className="text-sm text-ok">Diese Schicht ist inzwischen besetzt.</p>}
        {data && !data.isPublic && <p className="text-sm text-muted-foreground">Der Plan ist noch ein Entwurf. Du kannst direkt einteilen, aber noch niemanden fragen.</p>}
        {data?.open && (
          <div className="max-h-[55vh] space-y-4 overflow-y-auto">
            {list.length ? <ul className={LIST}>{list.map(row)}</ul> : <p className="text-sm text-muted-foreground">Niemand mit passender Qualifikation ist zu dieser Zeit frei.</p>}
            {away.length > 0 && (
              <section aria-labelledby="eigentlich-nicht-da" className="space-y-1.5">
                <h3 id="eigentlich-nicht-da" className="text-[14px] font-semibold">Eigentlich nicht da</h3>
                <p className="text-[12.5px] text-muted-foreground">{data.isPublic ? "Du kannst sie trotzdem fragen. Eingeteilt werden sie erst, wenn sie zusagen." : "Eingeteilt werden sie nur, wenn sie zugesagt haben."}</p>
                <ul className={LIST}>{away.map(row)}</ul>
              </section>
            )}
            {blocked.length > 0 && (
              <details open={!list.length && !away.length}>
                <summary className="cursor-pointer text-[13px] font-medium text-muted-foreground">Nicht möglich ({blocked.length})</summary>
                <ul className={cn(LIST, "mt-1.5")}>
                  {blocked.map((p) => (
                    <li key={p.userId} className="px-3 py-2">
                      <span className="block text-[14px]">{p.name}{p.position && <span className="text-muted-foreground"> · {p.position}</span>}</span>
                      <span className="block text-[12.5px] text-muted-foreground">{p.reason}</span>
                      <ContactLinks name={p.name} contact={p.contact} text={swapText(p.contact?.firstName ?? "", data.text, sender)} className="pt-2 pb-1" />
                    </li>
                  ))}
                </ul>
                {blocked.some((p) => p.absent) && <p className="mt-1.5 text-[12.5px] text-muted-foreground">Will jemand aus dem Urlaub einspringen, kürze zuerst den Urlaub unter „Abwesenheiten“.</p>}
              </details>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Schließen</Button>
          {data?.open && data.isPublic && list.length + away.length > 0 && <Button disabled={busy || !chosen.size} onClick={() => send({ mode: "ask", userIds: [...chosen] }, (n) => `${n} ${n === 1 ? "Person" : "Personen"} gefragt`, false)}>{chosen.size ? `${chosen.size} fragen` : "Ausgewählte fragen"}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const LIST = "divide-y rounded-[var(--radius)] border";

/** Eine Person zum Ankreuzen; children ist der Knopf zum direkten Einteilen. */
function CandidateRow({ person: c, text, askable, chosen, onToggle, children }: { person: Candidate; text: string; askable: boolean; chosen: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
      <label className="flex min-w-0 flex-1 basis-40 items-start gap-3">
        <input type="checkbox" className="mt-1" disabled={!askable} checked={chosen} onChange={onToggle} />
        <span className="min-w-0">
          <span className="block text-[14px] font-medium">{c.name}{c.position && <span className="font-normal text-muted-foreground"> · {c.position}</span>}</span>
          {c.away && <span className="block text-[12.5px] font-medium text-warn">{c.away}</span>}
          <span className="block text-[12.5px] text-muted-foreground">{[c.balanceMinutes !== null && "Konto " + signedHours(c.balanceMinutes), `${(c.plannedMinutes / 60).toLocaleString("de-DE", { maximumFractionDigits: 1 })} Std. in dieser Woche`, c.dayOff && "hat sonst frei"].filter(Boolean).join(" · ")}</span>
          {c.warnings.map((w) => <span key={w} className="block text-[12.5px] text-warn">{w}</span>)}
        </span>
      </label>
      <span className="ml-auto flex items-center gap-2">
        {/* Dezent rötlich, damit eine Absage nicht wie ein unbesetzter Platz ruft. */}
        {c.offer && <Badge variant="secondary" className={cn(c.offer === "DECLINED" && "bg-destructive/10 text-destructive")}>{STATES[c.offer]}</Badge>}
        {children}
      </span>
      <ContactLinks name={c.name} contact={c.contact} text={text} className="pl-7" />
    </li>
  );
}

type OwnOffer = { id: string; shiftId: string; date: string; shiftFrom: string; shiftTo: string; title: string | null; kind: string; hint: string | null; branch: { name: string; address: string | null } | null };
/** Anfragen an die angemeldete Person, mit Antwort per Antippen. */
export function OwnOffers() {
  const query = useQuery({ queryKey: ["dashboard", "offers"], queryFn: () => json<{ offers: OwnOffer[] }>("/api/offers") });
  const action = useAction();
  const offers = query.data?.offers ?? [];
  if (!offers.length) return null;
  const reply = (id: string, accept: boolean) => action.mutate({ url: "/api/offers/" + id, method: "PATCH", data: { accept }, message: accept ? "Danke! Du bist eingeteilt." : "Absage gesendet" }, { onError: () => { void query.refetch(); } });
  return (
    <section data-ziel="einspringen" className="app-panel overflow-hidden border-primary/50">
      <h2 className="app-panel-kopf border-b px-4 py-2.5 text-[15px] font-semibold tracking-[-0.02em]">Kannst du einspringen?</h2>
      <ul className="divide-y divide-[var(--linie-fein)]">
        {offers.map((o) => (
          <li key={o.id} data-ziel={"schicht-" + o.shiftId} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1"><p className="tabular text-[15px] font-medium">{dateLabel(o.date)} · {o.shiftFrom}–{o.shiftTo}</p><p className="text-[13px] text-muted-foreground">{[o.kind === "NIGHT_DUTY" && "Notdienst", o.title, o.branch?.name, o.branch?.address].filter(Boolean).join(" · ")}</p>{o.hint && <p className="text-[13px] font-medium text-warn">{o.hint}</p>}</div>
            <div className={cn("flex w-full gap-2 sm:w-auto")}>
              <Button className="flex-1" disabled={action.isPending} onClick={() => reply(o.id, true)}><Check className="size-4" />Ja, ich komme</Button>
              <Button className="flex-1" variant="outline" disabled={action.isPending} onClick={() => reply(o.id, false)}><X className="size-4" />Geht nicht</Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
