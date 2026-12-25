"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Plus, UserRoundSearch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { dateLabel } from "@/components/workforce/client";
import { ReplacementDialog } from "@/components/workforce/replacement";
import { summaryCan } from "@/lib/access-shared";
import { weekdayOf } from "@/lib/berlin";
import { gemeinsameAchse, hoechstwert, type Spanne } from "@/lib/besetzung";
import type { BesetzungTag, Einsatz, LueckeMitWeg } from "@/lib/besetzung-laden";
import { clock } from "@/lib/checks";
import { useCurrentMember } from "@/lib/hooks/use-current-member";
import { cn } from "@/lib/utils";
import { ShiftForm, type SchichtVorgabe } from "./shift-form";
import { Treppe } from "./treppe";

const ZEILE = "grid gap-x-3 sm:grid-cols-[9.5rem_minmax(0,1fr)]";

function vorgabeAus(l: LueckeMitWeg): SchichtVorgabe {
  // Mehrere gleichwertige Berufe lassen sich an einer Schicht nicht als "oder" verlangen.
  const eindeutig = l.qualifikation && !l.qualifikation.includes(",") ? l.qualifikation : "";
  return { shiftFrom: clock(l.von), shiftTo: clock(l.bis), maxEmployees: l.fehlt, qualification: eindeutig, pauseValue: l.bis - l.von > 360 ? 30 : 0 };
}

/** Ein Tag von oben nach unten: Luecken in Worten, ein Balken je Person, darunter die Kurve auf derselben Zeitachse. */
export function TagesBesetzungDialog({ tag, branchId, onClose }: { tag: BesetzungTag; branchId: string; onClose: () => void }) {
  const { data: me } = useCurrentMember();
  const darfPlanen = summaryCan(me?.access, "EDIT_SHIFTS", branchId);
  const [gesucht, setGesucht] = useState(""), [neu, setNeu] = useState<SchichtVorgabe | null>(null);
  const achse = gemeinsameAchse([tag]), max = hoechstwert([tag]);
  const soll = Math.max(0, ...tag.stufen.map((s) => s.soll ?? 0)), geregelt = tag.stufen.some((s) => s.geregelt);
  const da = new Set(tag.personen.filter((p) => !p.faelltAus).map((p) => p.userId)).size;

  /** Tastatur und Vorleseprogramm machen an der Kurve weiter, von der das Fenster kam. */
  function zurKurve(event: Event) {
    event.preventDefault();
    [...document.querySelectorAll<HTMLElement>(`[data-besetzung="${tag.date}"]`)].find((el) => el.offsetParent)?.focus();
  }

  return (
    <>
      <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
        <DialogContent className="p-4 sm:max-w-3xl sm:p-6" onCloseAutoFocus={zurKurve}>
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>Besetzung am {dateLabel(tag.date)}</DialogTitle>
            <DialogDescription>{[tag.lage === "feiertag" ? "Feiertag" : tag.lage === "geschlossen" ? "Geschlossen" : null, !da ? "Niemand eingeteilt" : da === 1 ? "1 Person eingeteilt" : `${da} Personen eingeteilt`].filter(Boolean).join(" · ")}</DialogDescription>
          </DialogHeader>

          {tag.luecken.length > 0 ? (
            <ul className="divide-y divide-[var(--linie-fein)] rounded-[var(--radius)] border border-destructive/40">
              {tag.luecken.map((l) => (
                <li key={l.von + l.text} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
                  <span className="tabular flex min-w-56 flex-1 items-center gap-2 text-[14px] font-medium text-destructive"><AlertTriangle className="size-4 shrink-0" />{l.text}</span>
                  {darfPlanen && !l.vorbei && (
                    <span className="flex flex-wrap gap-2">
                      {l.anfrage && <Button size="sm" title={`Schicht ${l.anfrage.shiftFrom}–${l.anfrage.shiftTo}`} onClick={() => setGesucht(l.anfrage!.shiftId)}><UserRoundSearch className="size-3.5" />Wer kann?</Button>}
                      {l.neu && tag.scheduleId && <Button size="sm" variant="outline" onClick={() => setNeu(vorgabeAus(l))}><Plus className="size-3.5" />Schicht dafür anlegen</Button>}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : geregelt ? (
            <p className="flex items-center gap-2 text-[14px] text-ok"><CheckCircle2 className="size-4" />Die Mindestbesetzung ist den ganzen Tag erreicht.</p>
          ) : null}

          <div className="space-y-1.5">
            <Zeitachse achse={achse} />
            {tag.personen.map((p) => (
              <div key={p.userId + p.faelltAus} className={ZEILE}>
                <Name name={p.name} zusatz={p.faelltAus ? "fällt aus" : p.beruf} warnung={p.faelltAus} />
                <Spur achse={achse}>{p.einsaetze.map((e) => <Balken key={e.shiftId} einsatz={e} achse={achse} art={p.faelltAus ? "aus" : "da"} />)}</Spur>
              </div>
            ))}
            {tag.offen.map((o) => (
              <div key={o.shiftId} className={ZEILE}>
                <Name name={o.plaetze === 1 ? "1 Platz frei" : `${o.plaetze} Plätze frei`} zusatz={o.titel} leise />
                <Spur achse={achse}><Balken einsatz={o} achse={achse} art="frei" /></Spur>
              </div>
            ))}
            <div className={cn(ZEILE, "pt-2")}>
              <div className="flex items-baseline gap-2 pb-1 text-[13px] font-medium sm:block sm:self-end">
                Personen vor Ort
                {soll > 0 && <span className="flex items-center gap-1.5 text-[12px] font-normal text-muted-foreground"><span aria-hidden="true" className="w-5 border-t border-dashed border-foreground/70" />Soll {soll}</span>}
              </div>
              <div role="img" aria-label={tag.stufen.filter((s) => s.anzahl || s.luecke).map((s) => `${clock(s.von)} bis ${clock(s.bis)}: ${s.anzahl}`).join(", ")} className="relative h-24 border-b border-foreground/25">
                <Linien achse={achse} />
                <Treppe stufen={tag.stufen} achse={achse} max={max} zahlen />
              </div>
            </div>
          </div>

          <div className="space-y-1 text-[12.5px] text-muted-foreground">
            {tag.pausen && <p>Pausen haben im Plan keine Uhrzeit und sind hier nicht abgezogen. Während einer Pause ist eine Person weniger da.</p>}
            {tag.lage === "offen" && !soll && (
              <p>
                {geregelt ? "Regeln gibt es an diesem Tag nur für einzelne Berufe, nicht für die Zahl der Personen insgesamt." : "Für diesen Tag ist keine Mindestbesetzung eingetragen, deshalb werden keine Lücken gemeldet."}
                {me?.access?.isAdmin && <> <Link href="/divisions" className="font-medium text-foreground underline underline-offset-2">Mindestbesetzung eintragen</Link></>}
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
      {gesucht && <ReplacementDialog shiftId={gesucht} onClose={() => setGesucht("")} />}
      {neu && tag.scheduleId && <ShiftForm open onOpenChange={(v) => { if (!v) setNeu(null); }} scheduleId={tag.scheduleId} branchId={branchId} defaultDayOfWeek={weekdayOf(tag.date)} vorgabe={neu} />}
    </>
  );
}

const ort = (minute: number, achse: Spanne) => ((minute - achse.von) / (achse.bis - achse.von)) * 100 + "%";
function stunden(achse: Spanne) {
  const dauer = (achse.bis - achse.von) / 60, schritt = dauer <= 6 ? 1 : dauer <= 13 ? 2 : 4;
  return Array.from({ length: Math.floor(dauer / schritt) + 1 }, (_, i) => achse.von + i * schritt * 60);
}

function Zeitachse({ achse }: { achse: Spanne }) {
  return (
    <div className={ZEILE} aria-hidden="true">
      <span className="hidden sm:block" />
      <div className="relative h-4">
        {stunden(achse).map((m) => <span key={m} className="tabular absolute -translate-x-1/2 text-[11px] first:translate-x-0 leading-4 text-muted-foreground" style={{ left: ort(m, achse) }}>{m / 60}</span>)}
      </div>
    </div>
  );
}
function Linien({ achse }: { achse: Spanne }) {
  return <>{stunden(achse).map((m) => <span key={m} aria-hidden="true" className="absolute inset-y-0 w-px bg-[var(--linie-fein)]" style={{ left: ort(m, achse) }} />)}</>;
}
function Spur({ achse, children }: { achse: Spanne; children: React.ReactNode }) {
  return <div className="relative h-7"><Linien achse={achse} />{children}</div>;
}
function Name({ name, zusatz, warnung, leise }: { name: string; zusatz: string | null; warnung?: boolean; leise?: boolean }) {
  return (
    <div className="flex min-w-0 items-baseline gap-1.5 text-[13px] leading-tight sm:block">
      <span className={cn("truncate sm:block", leise && "text-muted-foreground")}>{name}</span>
      {zusatz && <span className={cn("truncate text-[11.5px] sm:block", warnung ? "font-medium text-destructive" : "text-muted-foreground")}>{zusatz}</span>}
    </div>
  );
}
function Balken({ einsatz, achse, art }: { einsatz: Einsatz; achse: Spanne; art: "da" | "aus" | "frei" }) {
  const von = Math.max(einsatz.von, achse.von), bis = Math.min(einsatz.bis, achse.bis);
  if (von >= bis) return null;
  const zeit = `${einsatz.shiftFrom}–${einsatz.shiftTo}`;
  return (
    <span
      title={[zeit, einsatz.notdienst ? "Notdienst" : null, einsatz.titel].filter(Boolean).join(" · ")}
      style={{ left: ort(von, achse), width: ((bis - von) / (achse.bis - achse.von)) * 100 + "%" }}
      className={cn(
        "@container tabular absolute inset-y-0.5 flex items-center overflow-hidden rounded-[5px] text-[11.5px] whitespace-nowrap",
        art === "da" ? "bg-primary text-primary-foreground" : "border border-dashed bg-card text-muted-foreground",
        art === "aus" && "border-destructive/60 line-through"
      )}
    >
      {/* Passt die Zeit nicht in den Balken, zeigt sie die Achse darueber. */}
      <span className="hidden px-1.5 @min-[5.5rem]:inline">{zeit}{einsatz.notdienst && " Notdienst"}</span>
    </span>
  );
}
