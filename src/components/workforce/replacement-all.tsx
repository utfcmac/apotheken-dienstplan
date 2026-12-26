"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { stepInText, type CallContact } from "@/lib/contacts";
import { useCurrentMember } from "@/lib/hooks/use-current-member";
import { signedHours } from "./account";
import { dateLabel, ErrorMessage, json } from "./client";
import { ContactLinks } from "./contact-links";

type ShiftRow = { shiftId: string; date: string; shiftFrom: string; shiftTo: string; title: string | null; branch: string | null; isPublic: boolean; open: boolean };
type Fit = { shiftId: string; dayOff: boolean; warnings: string[]; offer: "OPEN" | "ACCEPTED" | "DECLINED" | "CLOSED" | null; away: string | null };
type Person = { userId: string; name: string; position: string | null; balanceMinutes: number | null; contact: CallContact | null; shifts: Fit[] };

const toggled = (old: Set<string>, id: string) => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next; };
const askable = (f: Fit) => f.offer !== "OPEN" && f.offer !== "DECLINED";
const shifts = (n: number) => `${n} ${n === 1 ? "Schicht" : "Schichten"}`;
const label = "flex items-start gap-3 px-3 py-2.5";

/** Angaben in einer Zeile; Absagen am Ende dezent rot. */
export function Details({ parts, declined }: { parts: (string | number | false)[]; declined: number }) {
  const text = parts.filter(Boolean).join(" · ");
  return <>{text}{declined > 0 && <>{text && " · "}<span className="text-destructive">{declined} abgesagt</span></>}</>;
}

/** Ersatz fuer alle Schichten eines laengeren Ausfalls: einmal auswaehlen, einmal fragen. */
export function ReplacementForAll({ shiftIds, name, onClose }: { shiftIds: string[]; name: string; onClose: () => void }) {
  // Auswahl beim Oeffnen festhalten: vergebene Schichten verschwinden sonst mitten im Vorgang.
  const [ids] = useState(shiftIds);
  const query = useQuery({ queryKey: ["schedule", "replacements", "all", ids], queryFn: () => json<{ shifts: ShiftRow[]; people: Person[] }>("/api/replacements?schichten=" + ids.join(",")) });
  const client = useQueryClient(), me = useCurrentMember().data?.user;
  const [left, setLeft] = useState<Set<string>>(new Set()), [chosen, setChosen] = useState<Set<string>>(new Set()), [busy, setBusy] = useState(false), [withAway, setWithAway] = useState(false);
  const data = query.data;
  const usable = data?.shifts.filter((s) => s.open && s.isPublic) ?? [], picked = usable.filter((s) => !left.has(s.shiftId));
  const people = (data?.people ?? []).map((p) => {
    const fits = p.shifts.filter((f) => (withAway || !f.away) && picked.some((s) => s.shiftId === f.shiftId));
    return { ...p, fits, fresh: fits.filter(askable) };
  }).filter((p) => p.fits.length);
  const asking = people.filter((p) => chosen.has(p.userId) && p.fresh.length), able = people.filter((p) => p.fresh.length);
  const hasAway = (data?.people ?? []).some((p) => p.shifts.some((f) => f.away && picked.some((s) => s.shiftId === f.shiftId)));
  const uncovered = picked.filter((s) => !people.some((p) => p.fits.some((f) => f.shiftId === s.shiftId)));
  const drafts = data?.shifts.filter((s) => s.open && !s.isPublic).length ?? 0;
  const day = (id: string) => { const s = data!.shifts.find((x) => x.shiftId === id)!; return dateLabel(s.date); };

  /** Die kuerzere Aufzaehlung: welche Tage gehen oder welche nicht. */
  const part = (fits: Fit[]) => {
    const missing = picked.filter((s) => !fits.some((f) => f.shiftId === s.shiftId));
    return missing.length < fits.length ? `, nicht ${missing.map((s) => dateLabel(s.date)).join("; ")}` : `: ${fits.map((f) => day(f.shiftId)).join("; ")}`;
  };

  /** Fertiger Text mit den Schichten, die zur Person passen und die sie noch nicht abgesagt hat. */
  const message = (p: { contact: CallContact | null; fits: Fit[] }) => stepInText(p.contact?.firstName ?? "", picked.filter((s) => p.fits.some((f) => f.shiftId === s.shiftId && f.offer !== "DECLINED")).map((s) => `${dateLabel(s.date)}, ${s.shiftFrom}–${s.shiftTo}${s.branch ? " · " + s.branch : ""}`), me ? me.firstName + " " + me.lastName : "");

  async function send() {
    setBusy(true);
    try {
      const result = await json<{ people: number; shifts: number }>("/api/replacements", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ shiftIds: picked.map((s) => s.shiftId), userIds: asking.map((p) => p.userId), away: withAway }) });
      if (result.people) toast.success(`${result.people} ${result.people === 1 ? "Person" : "Personen"} für ${shifts(result.shifts)} gefragt`);
      else toast.info("Niemand wurde neu gefragt. Die Auswahl passt inzwischen nicht mehr.");
      setChosen(new Set());
      client.invalidateQueries();
      if (result.people) onClose();
    } catch (error) { toast.error((error as Error).message); } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Ersatz für {name}</DialogTitle>
          <DialogDescription>Jede Person wird nur für die Schichten gefragt, die zu ihr passen, und bekommt eine einzige Nachricht. Je Schicht gilt die erste Zusage.</DialogDescription>
        </DialogHeader>
        <ErrorMessage error={query.error} />
        {query.isPending && <p className="text-sm">Lädt …</p>}
        {data && (
          <>
            <fieldset className="min-w-0 space-y-1.5">
              <legend className="mb-1.5 text-[13px] font-semibold">Schichten</legend>
              <ul className="max-h-[28vh] divide-y overflow-y-auto rounded-[var(--radius)] border">
                {data.shifts.map((s) => (
                  <li key={s.shiftId}>
                    <label className={label}>
                      <input type="checkbox" className="mt-1" disabled={!s.open || !s.isPublic} checked={s.open && s.isPublic && !left.has(s.shiftId)} onChange={() => setLeft((old) => toggled(old, s.shiftId))} />
                      <span className="tabular min-w-0 text-[14px]">
                        {dateLabel(s.date)} · {s.shiftFrom}–{s.shiftTo}
                        <span className="text-muted-foreground">{[s.branch, s.title].filter(Boolean).map((t) => " · " + t)}</span>
                        {!s.open ? <span className="text-ok"> · besetzt</span> : !s.isPublic && <span className="text-muted-foreground"> · Entwurf</span>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              {drafts > 0 && <p className="text-[12.5px] text-muted-foreground">{shifts(drafts)} im Entwurf: Dort kannst du erst nach dem Veröffentlichen fragen oder einzeln direkt einteilen.</p>}
            </fieldset>

            {picked.length > 0 && (
              <fieldset className="min-w-0 space-y-1.5">
                <legend className="mb-1.5 flex w-full items-center justify-between gap-3 text-[13px] font-semibold">
                  Wen fragen?
                  {able.length > 1 && <Button size="xs" variant="ghost" onClick={() => setChosen(asking.length === able.length ? new Set() : new Set(able.map((p) => p.userId)))}>{asking.length === able.length ? "Auswahl aufheben" : "Alle auswählen"}</Button>}
                </legend>
                {hasAway && (
                  <label className="flex items-start gap-3 pb-1 text-[13px]">
                    <input type="checkbox" className="mt-0.5" checked={withAway} onChange={(e) => setWithAway(e.target.checked)} />
                    <span>Auch fragen, wer eigentlich nicht da ist</span>
                  </label>
                )}
                {people.length ? (
                  <ul className="max-h-[36vh] divide-y overflow-y-auto rounded-[var(--radius)] border">
                    {people.map((p) => {
                      const waiting = p.fits.filter((f) => f.offer === "OPEN").length, no = p.fits.filter((f) => f.offer === "DECLINED").length;
                      const care = p.fits.filter((f) => f.warnings.length);
                      const verb = p.fits.some((f) => f.away) ? "passt für" : "kann";
                      return (
                        <li key={p.userId}>
                          <label className={label}>
                            <input type="checkbox" className="mt-1" disabled={!p.fresh.length} checked={chosen.has(p.userId) && p.fresh.length > 0} onChange={() => setChosen((old) => toggled(old, p.userId))} />
                            <span className="min-w-0">
                              <span className="block text-[14px] font-medium">{p.name}{p.position && <span className="font-normal text-muted-foreground"> · {p.position}</span>}</span>
                              <span className="block text-[12.5px] text-muted-foreground">
                                <Details declined={no} parts={[p.fits.length === picked.length ? (picked.length === 1 ? `${verb} diese Schicht` : `${verb} alle ${picked.length} Schichten`) : `${verb} ${p.fits.length} von ${picked.length}${part(p.fits)}`, p.balanceMinutes !== null && "Konto " + signedHours(p.balanceMinutes), waiting && `${waiting} schon gefragt`]} />
                              </span>
                              {p.fits.some((f) => f.away) && <span className="block text-[12.5px] font-medium text-warn">Eigentlich nicht da: {p.fits.filter((f) => f.away).map((f) => `${day(f.shiftId)} ${f.away}`).join("; ")}</span>}
                              {p.fits.some((f) => f.dayOff) && <span className="block text-[12.5px] text-muted-foreground">Hat sonst frei: {p.fits.filter((f) => f.dayOff).map((f) => day(f.shiftId)).join("; ")}</span>}
                              {care.length > 0 && <span className="block text-[12.5px] text-warn">{care.length === 1 ? `${day(care[0].shiftId)}: ${care[0].warnings.join(" · ")}` : `Bei ${care.length} Schichten gibt es Hinweise zu Ruhe- oder Arbeitszeit (${care.map((f) => day(f.shiftId)).join("; ")})`}</span>}
                            </span>
                          </label>
                          {p.fits.some((f) => f.offer !== "DECLINED") && <div className="px-3 pb-2.5 empty:hidden"><ContactLinks name={p.name} contact={p.contact} text={message(p)} className="pl-7" /></div>}
                        </li>
                      );
                    })}
                  </ul>
                ) : <p className="text-sm text-muted-foreground">Niemand mit passender Qualifikation ist zu diesen Zeiten frei.</p>}
                {people.length > 0 && uncovered.length > 0 && <p className="text-[12.5px] text-warn">Für {uncovered.map((s) => dateLabel(s.date)).join("; ")} ist niemand Passendes frei.</p>}
              </fieldset>
            )}
          </>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Schließen</Button>
          {able.length > 0 && <Button disabled={busy || !asking.length} onClick={send}>{asking.length ? `${asking.length} ${asking.length === 1 ? "Person" : "Personen"} fragen` : "Ausgewählte fragen"}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
