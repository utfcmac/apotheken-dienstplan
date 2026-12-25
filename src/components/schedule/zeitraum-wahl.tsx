"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ersterMonat, titelVon, type Stufe } from "@/lib/abwesenheit-zeitraum";
import { addDate, weekDate } from "@/lib/berlin";
import { gleicheWoche, gleicherMonat, monatVersetzt, wocheText, wochenImMonat, type Monat, type Woche } from "@/lib/plan-zeitraum";
import { cn } from "@/lib/utils";
import { dayNames, monthNames, monthNamesLong } from "@/lib/utils/calendar";

interface ZeitraumWahlProps {
  /** Gewaehlte Woche; null in der Monatsansicht. */
  woche: Woche | null;
  monat: Monat;
  /** Ohne Woche: was gewaehlt wird. */
  stufe?: Stufe;
  /** Heutiger Tag, "2026-12-25" */
  heute: string;
  zuWoche?: (woche: Woche) => string;
  zuMonat: (monat: Monat) => string;
}

const tagMonat = (datum: string) => datum.slice(8) + "." + datum.slice(5, 7) + ".";

/** Auswahl ohne Wochen: die Monate oder Quartale eines Jahres oder neun Jahre. */
function eintraege(stufe: Stufe, blatt: Monat): { m: Monat; kurz: string }[] {
  if (stufe === "jahr") return Array.from({ length: 9 }, (_, i) => ({ m: { month: blatt.month, year: blatt.year - 4 + i }, kurz: String(blatt.year - 4 + i) }));
  if (stufe === "quartal") return [1, 4, 7, 10].map((month) => ({ m: { month, year: blatt.year }, kurz: `${monthNames[month - 1]} – ${monthNames[month + 1]}` }));
  return monthNames.map((kurz, i) => ({ m: { month: i + 1, year: blatt.year }, kurz }));
}
const BLAETTERN: Record<Stufe, { um: number; text: string }> = { monat: { um: 12, text: "Ein Jahr" }, quartal: { um: 12, text: "Ein Jahr" }, jahr: { um: 108, text: "Neun Jahre" } };

/** Zeitraum als Ueberschrift; ein Klick oeffnet die Auswahl. Markiert ist darin immer genau ein Eintrag. */
export function ZeitraumWahl({ woche, monat, stufe = "monat", heute, zuWoche, zuMonat }: ZeitraumWahlProps) {
  const [offen, setOffen] = useState(false);
  // Monat (Wochenansichten) oder Jahr (Monatsansicht), in dem gerade geblaettert wird.
  const [blatt, setBlatt] = useState(monat);
  const montag = woche && weekDate(woche.year, woche.weekNumber, 1);
  const blaettern = woche ? { um: 1, text: "Einen Monat" } : BLAETTERN[stufe];
  const schliessen = () => setOffen(false);

  return (
    <Popover
      open={offen}
      onOpenChange={(auf) => {
        if (auf) setBlatt(monat);
        setOffen(auf);
      }}
    >
      <h1 className="app-kennzahl flex min-w-0 text-[18px] leading-none sm:text-[20px]">
        <PopoverTrigger className="relative flex min-w-0 items-baseline gap-1.5 whitespace-nowrap after:absolute after:-inset-x-1 after:-inset-y-2.5" title="Zeitraum wählen">
          {woche && montag ? (
            <>
              KW {woche.weekNumber}
              <span className="truncate text-[12px] font-normal tracking-normal text-muted-foreground sm:text-[13px]">
                {tagMonat(montag)}–{tagMonat(addDate(montag, 6))}
                <span className="hidden sm:inline">{addDate(montag, 6).slice(0, 4)}</span>
              </span>
            </>
          ) : (
            <span className="-mb-1 truncate pb-1">{titelVon(stufe, monat)}</span>
          )}
          <ChevronDown className="size-3.5 shrink-0 self-center text-muted-foreground" />
        </PopoverTrigger>
      </h1>
      <PopoverContent align="start" sideOffset={10} className="w-[19rem] p-3">
        <div className="mb-2 flex items-center justify-between">
          <Button variant="ghost" size="icon-sm" aria-label={blaettern.text + " zurück"} onClick={() => setBlatt(monatVersetzt(blatt, -blaettern.um))}>
            <ChevronLeft className="size-4" />
          </Button>
          <span className="tabular text-[14px] font-semibold" aria-live="polite">{woche ? monthNamesLong[blatt.month - 1] + " " : ""}{!woche && stufe === "jahr" ? `${blatt.year - 4} – ${blatt.year + 4}` : blatt.year}</span>
          <Button variant="ghost" size="icon-sm" aria-label={blaettern.text + " weiter"} onClick={() => setBlatt(monatVersetzt(blatt, blaettern.um))}>
            <ChevronRight className="size-4" />
          </Button>
        </div>
        {woche && zuWoche ? (
          <>
            <div aria-hidden="true" className="grid grid-cols-8 pb-1 text-center text-[11px] font-semibold text-muted-foreground">
              <span>KW</span>
              {dayNames.map((name) => <span key={name}>{name}</span>)}
            </div>
            {/* Platz für sechs Wochen, damit die Auswahl beim Blaettern gleich hoch bleibt. */}
            <div className="h-[13.5rem]">
              {wochenImMonat(blatt).map((w) => {
                const gewaehlt = gleicheWoche(w, woche);
                const tage = Array.from({ length: 7 }, (_, i) => weekDate(w.year, w.weekNumber, i + 1));
                return (
                  <Link
                    key={wocheText(w)}
                    href={zuWoche(w)}
                    onClick={schliessen}
                    aria-current={gewaehlt ? "date" : undefined}
                    aria-label={`KW ${w.weekNumber}, ${tagMonat(tage[0])} bis ${tagMonat(tage[6])}${tage[6].slice(0, 4)}`}
                    className={cn("tabular grid h-9 grid-cols-8 items-center rounded-[var(--radius)] text-center text-[13px]", gewaehlt ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
                  >
                    <span className="text-[12px] font-semibold">{w.weekNumber}</span>
                    {tage.map((t) => (
                      <span key={t} className={cn(Number(t.slice(5, 7)) !== blatt.month && "opacity-50", t === heute && "font-bold underline underline-offset-4")}>{Number(t.slice(8))}</span>
                    ))}
                  </Link>
                );
              })}
            </div>
          </>
        ) : (
          <div className={cn("grid gap-1", stufe === "quartal" ? "grid-cols-2" : "grid-cols-3")}>
            {eintraege(stufe, blatt).map(({ m, kurz }) => {
              const gewaehlt = gleicherMonat(ersterMonat(stufe, m), ersterMonat(stufe, monat));
              return (
                <Link
                  key={kurz}
                  href={zuMonat(m)}
                  onClick={schliessen}
                  aria-current={gewaehlt ? "date" : undefined}
                  aria-label={titelVon(stufe, m)}
                  className={cn("flex h-10 items-center justify-center rounded-[var(--radius)] text-[13px] font-medium", gewaehlt ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
                >
                  {kurz}
                </Link>
              );
            })}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
