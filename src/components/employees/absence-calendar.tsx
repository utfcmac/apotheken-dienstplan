"use client";

import { useEffect, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorMessage, json } from "@/components/workforce/client";
import { spanneVon, type Stufe } from "@/lib/abwesenheit-zeitraum";
import { addDate, isoWeek, weekdayOf } from "@/lib/berlin";
import type { Monat } from "@/lib/plan-zeitraum";
import type { FerienAnzeige } from "@/lib/schulferien";
import { cn } from "@/lib/utils";
import { dayNames, monthNames, monthNamesLong } from "@/lib/utils/calendar";
import { AbsenceForm, type AbsenceData } from "./absence-form";

type Overview = {
  year: number; holidays: string[];
  blocked: { id: string; name: string; from: string; to: string }[];
  schulferien: FerienAnzeige;
  people: { userId: string; name: string; position: string | null; vacation: { total: number; taken: number; requested: number; remaining: number } | null; absences: { id: string; from: string; to: string; pending: boolean; name: string; color: string }[] }[];
};

const DAY = 86_400_000;
/** Mindestbreite aus der Zahl der Tage (--tage): am Computer passt der ganze Zeitraum ab 1024 Pixeln Fensterbreite, auf dem Handy wird seitlich geschoben. */
const BREITE: Record<Stufe, string> = { monat: "h-14 min-w-[calc(var(--tage)*28px)] md:min-w-[calc(var(--tage)*14px)]", quartal: "h-14 min-w-[calc(var(--tage)*9px)] md:min-w-[calc(var(--tage)*5px)]", jahr: "h-8 min-w-[600px] md:min-w-[460px]" };
/** Ab so vielen sichtbaren Tagen passt eine Beschriftung in den Balken. */
const TEXT_AB: Record<Stufe, number> = { monat: 2, quartal: 9, jahr: Infinity };
/** Schulferien: ab wie vielen Tagen Kuerzel und voller Name in den Streifen passen. */
const FERIEN_AB: Record<Stufe, { kurz: number; name: number }> = { monat: { kurz: 1, name: 4 }, quartal: { kurz: 3, name: 13 }, jahr: { kurz: 10, name: Infinity } };
const NAME = "sticky left-0 z-10 w-28 shrink-0 border-r border-[var(--linie-fein)] px-3 md:w-40 xl:w-44";
const REST = "w-24 shrink-0 px-3 text-right xl:w-32";
const WOCHENENDE = "bg-[repeating-linear-gradient(135deg,transparent_0_3px,color-mix(in_oklab,var(--ink)_9%,transparent)_3px_4px)]";

const label = (d: string) => d.slice(8) + "." + d.slice(5, 7) + ".";
const number = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });
/** Schwarz oder Weiss, je nachdem, was auf der Kategoriefarbe (#rrggbb) besser lesbar ist. */
function schriftAuf(farbe: string) {
  const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(farbe.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000" : "#fff";
}

interface AbsenceCalendarProps {
  stufe: Stufe;
  monat: Monat;
  heute: string;
  /** Zaehlt hoch, wenn "Heute" gedrueckt wird. */
  sprung: number;
  absences: AbsenceData[];
  onNeu: (vorgabe: { from: string; userId: string }) => void;
}

/** Monat, Quartal oder Jahr: eine Zeile je Person, Balken je Abwesenheit. */
export function AbsenceCalendar({ stufe, monat, heute, sprung, absences, onNeu }: AbsenceCalendarProps) {
  const [editing, setEditing] = useState<AbsenceData | null>(null);
  const rahmen = useRef<HTMLDivElement>(null), flaeche = useRef<HTMLDivElement>(null);
  const query = useQuery({ queryKey: ["absences", "overview", monat.year], queryFn: () => json<Overview>("/api/absences/overview?year=" + monat.year), placeholderData: keepPreviousData });
  const d = query.data, geladen = !!d;

  const { von, bis } = spanneVon(stufe, monat);
  const at = (datum: string) => (Date.parse(datum) - Date.parse(von)) / DAY;
  const total = at(bis) + 1;
  const pos = (tag: number) => (tag / total) * 100 + "%";
  const sichtbar = (p: { from: string; to: string }) => p.from <= bis && p.to >= von;
  const tageIn = (p: { from: string; to: string }) => Math.min(total, at(p.to) + 1) - Math.max(0, at(p.from));
  const box = (p: { from: string; to: string }) => ({ left: pos(Math.max(0, at(p.from))), width: pos(tageIn(p)) });
  const heuteDrin = heute >= von && heute <= bis;

  // Der Kalender beginnt vorn. Nur wenn der heutige Tag dann nicht zu sehen waere, rueckt er ins Bild.
  useEffect(() => {
    if (!geladen || !rahmen.current || !flaeche.current) return;
    const breite = flaeche.current.offsetWidth, tag = (Date.parse(heute) - Date.parse(von)) / DAY;
    const vornZuSehen = flaeche.current.offsetLeft + ((tag + 1) / total) * breite <= rahmen.current.clientWidth;
    rahmen.current.scrollLeft = heuteDrin && !vornZuSehen ? Math.max(0, (tag / total) * breite - 60) : 0;
  }, [geladen, stufe, von, total, heute, heuteDrin, sprung]);

  if (query.error) return <ErrorMessage error={query.error} />;
  if (!d) return <Skeleton className="h-96 w-full" />;

  const tage = stufe === "jahr" ? [] : Array.from({ length: total }, (_, i) => { const datum = addDate(von, i); return { datum, wochentag: weekdayOf(datum) }; });
  const monate = Array.from({ length: stufe === "jahr" ? 12 : stufe === "quartal" ? 3 : 0 }, (_, i) => { const m = Number(von.slice(5, 7)) - 1 + i; return { m, tag: at(`${monat.year}-${String(m + 1).padStart(2, "0")}-01`) }; });
  // Erste Woche ab Monatsanfang, danach jeder Montag.
  const wochen = tage.filter((t, i) => i === 0 || t.wochentag === 1).map((t) => ({ tag: at(t.datum), kw: isoWeek(t.datum).weekNumber, laenge: Math.min(8 - t.wochentag, total - at(t.datum)) }));
  const kategorien = [...new Map(d.people.flatMap((p) => p.absences.filter(sichtbar)).map((x) => [x.name, x.color]))].sort((a, b) => a[0].localeCompare(b[0], "de"));
  const sperren = d.blocked.filter(sichtbar), feiertage = d.holidays.filter((h) => h >= von && h <= bis);
  const tagTitel = (datum: string, wochentag: number) => [`${dayNames[wochentag - 1]}, ${label(datum)}`, feiertage.includes(datum) && "Feiertag", ...sperren.filter((p) => p.from <= datum && p.to >= datum).map((p) => "Urlaubssperre: " + p.name)].filter(Boolean).join(" · ");

  const hintergrund = (
    <>
      {stufe === "jahr" && monate.map(({ m, tag }) => <span key={m} className="absolute inset-y-0 border-l border-[var(--linie-fein)] first:border-l-0" style={{ left: pos(tag) }} />)}
      {stufe === "monat" && heuteDrin && <span className="absolute inset-y-0 bg-[var(--flaeche-heute)]" style={box({ from: heute, to: heute })} />}
      {/* Durchscheinend uebereinander: je mehr Laender Ferien haben, desto dunkler. */}
      {d.schulferien.ferien.filter(sichtbar).map((p) => <span key={p.id} className="absolute inset-y-0 bg-foreground/[0.045]" style={box(p)} />)}
      {sperren.map((p) => <span key={p.id} title={`${p.name} (${label(p.from)}–${label(p.to)})`} className="absolute inset-y-0 bg-warn/20" style={box(p)} />)}
      {feiertage.map((h) => <span key={h} className="absolute inset-y-0 bg-foreground/15" style={box({ from: h, to: h })} />)}
      {heuteDrin && <span className={cn("absolute inset-y-0", stufe === "monat" ? "border-x border-primary" : "w-px bg-primary")} style={stufe === "monat" ? box({ from: heute, to: heute }) : { left: pos(at(heute)) }} />}
    </>
  );

  return (
    <section className="space-y-3">
      <div ref={rahmen} data-kalender={stufe} className={cn("app-panel relative overflow-x-auto transition-opacity", query.isPlaceholderData && "opacity-60")}>
        <div className="w-max min-w-full">
          <div className="app-panel-kopf flex border-b text-[12px] text-muted-foreground">
            <div className={cn(NAME, "app-panel-kopf flex items-end py-2")}>Person</div>
            <div ref={flaeche} className={cn("relative flex-1", BREITE[stufe])} style={{ "--tage": total } as React.CSSProperties}>
              {monate.map(({ m, tag }) => (
                <span key={m} className={cn("absolute top-2 pl-1", stufe === "quartal" && "font-semibold text-foreground")} style={{ left: pos(tag) }}>{stufe === "jahr" ? monthNames[m] : monthNamesLong[m]}</span>
              ))}
              {wochen.map(({ tag, kw, laenge }) => (
                <span key={tag} className={cn("tabular absolute overflow-hidden pl-1 text-[11px] whitespace-nowrap", stufe === "monat" ? "top-1" : "bottom-1.5")} style={{ left: pos(tag), width: pos(laenge) }}>
                  {stufe === "monat" ? (laenge > 1 ? "KW " + kw : null) : laenge > 2 ? kw : null}
                </span>
              ))}
              {stufe === "monat" && tage.map(({ datum, wochentag }, i) => (
                <span key={datum} aria-current={datum === heute ? "date" : undefined} title={tagTitel(datum, wochentag)} className={cn("absolute bottom-1 flex flex-col items-center text-[11px] leading-4 md:max-xl:text-[10px]", wochentag < 6 && "text-foreground")} style={{ left: pos(i), width: pos(1) }}>
                  {dayNames[wochentag - 1]}
                  <span className={cn("tabular min-w-5 rounded-[4px] px-0.5 text-center text-[12px] font-semibold md:max-xl:min-w-0 md:max-xl:text-[10.5px]", datum === heute && "bg-primary text-primary-foreground")}>{Number(datum.slice(8))}</span>
                </span>
              ))}
            </div>
            <div className={cn(REST, "flex items-end justify-end py-2")}>Resturlaub</div>
          </div>
          {d.schulferien.laender.map((land) => {
            const ferien = d.schulferien.ferien.filter((f) => f.region === land.code);
            return (
              <div key={land.name} data-ferien={land.code ?? ""} className="app-panel-kopf flex items-center text-[11.5px] text-muted-foreground">
                <div className={cn(NAME, "app-panel-kopf truncate py-[3px]")}><span className={cn("font-semibold text-foreground", land.code ? "mr-1.5 inline-block w-5" : "md:hidden")}>{land.code ?? "Ferien"}</span><span className="max-md:sr-only">{land.name}</span></div>
                <div className="relative h-4 flex-1">
                  {ferien.filter(sichtbar).map((f) => {
                    const text = `${land.name}: ${f.name}, ${label(f.from)}–${label(f.to)}`, n = tageIn(f);
                    return (
                      <span key={f.id} role="img" aria-label={text} title={text} className="absolute inset-y-0 min-w-[3px] truncate rounded-[2px] bg-foreground/20 text-center text-[10px] leading-4 font-semibold text-foreground" style={box(f)}>
                        {n >= FERIEN_AB[stufe].name ? f.name : n >= FERIEN_AB[stufe].kurz ? land.code : null}
                      </span>
                    );
                  })}
                  {!ferien.length && !query.isPlaceholderData && <span className="absolute inset-y-0 pl-1 leading-4 whitespace-nowrap">keine Ferientermine für {d.year} hinterlegt</span>}
                </div>
                <div className={REST} />
              </div>
            );
          })}
          {d.schulferien.laender.length > 0 && <div className="border-b" />}
          {d.people.map((p) => (
            <div key={p.userId} data-person={p.userId} className="flex border-b border-[var(--linie-fein)] last:border-b-0">
              <div className={cn(NAME, "bg-[var(--flaeche-panel)] py-1.5")}><p className="truncate text-[13px] font-medium">{p.name}</p><p className="truncate text-[11.5px] text-muted-foreground">{p.position}</p></div>
              <div className="relative flex-1">
                {hintergrund}
                {/* Abkuerzung fuer die Maus; mit der Tastatur geht es ueber den Knopf oben. */}
                {tage.length > 0 && (
                  <div aria-hidden="true" className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${total}, minmax(0, 1fr))` }}
                    onClick={(e) => { const tag = (e.target as HTMLElement).dataset.datum; if (tag) onNeu({ from: tag, userId: p.userId }); }}>
                    {tage.map(({ datum, wochentag }, i) => (
                      <span key={datum} data-datum={datum} title={tagTitel(datum, wochentag)}
                        className={cn("cursor-pointer hover:bg-foreground/10", wochentag > 5 && WOCHENENDE, i > 0 && (stufe === "monat" || wochentag === 1 || datum.endsWith("-01")) && "border-l border-[var(--linie-fein)]", i > 0 && datum.endsWith("-01") && "border-[var(--linie)]")} />
                    ))}
                  </div>
                )}
                {p.absences.filter(sichtbar).map((x) => {
                  const hinweis = x.to > bis ? " bis " + label(x.to) : x.from < von ? " seit " + label(x.from) : "";
                  return (
                    <button key={x.id} data-ziel={"abwesenheit-" + x.id} type="button" aria-label={`${p.name}: ${x.name}, ${label(x.from)} bis ${label(x.to)}${x.pending ? ", beantragt" : ""}`} title={`${x.name} ${label(x.from)}–${label(x.to)}${x.pending ? " (beantragt)" : ""}`}
                      onClick={() => setEditing(absences.find((y) => y.id === x.id) ?? null)}
                      className={cn("absolute top-1/2 min-w-1 scroll-ml-32 -translate-y-1/2 [--ziel-abstand:2px] md:scroll-ml-52 truncate rounded-[3px] text-left text-[11.5px] font-medium hover:ring-2 hover:ring-ring", stufe === "jahr" ? "h-5" : "h-6", x.from < von && "rounded-l-none", x.to > bis && "rounded-r-none")}
                      style={{ ...box(x), ...(x.pending ? { border: "1.5px dashed " + x.color, background: "color-mix(in srgb, " + x.color + " 25%, var(--flaeche-panel))" } : { background: x.color, color: schriftAuf(x.color) }) }}>
                      {tageIn(x) >= TEXT_AB[stufe] && <span className="px-1.5">{x.name}{hinweis}</span>}
                    </button>
                  );
                })}
              </div>
              <div className={cn(REST, "tabular py-1.5 text-[13px]")}>{p.vacation ? <><span className={p.vacation.remaining < 0 ? "font-semibold text-destructive" : "font-semibold"}>{number(p.vacation.remaining)}</span> von {number(p.vacation.total)}{p.vacation.requested > 0 && <span className="block text-[11.5px] text-muted-foreground">{number(p.vacation.requested)} beantragt</span>}</> : "–"}</div>
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-[12.5px] text-muted-foreground">
        {kategorien.map(([name, farbe]) => <span key={name}><span className="mr-1.5 inline-block size-3 rounded-sm align-[-1px]" style={{ background: farbe }} />{name}</span>)}
        {/* Auf dem Handy ist neben dem Kalender nur Platz fuer die Kuerzel. */}
        {d.schulferien.laender.map((land) => land.code && <span key={land.code} className="md:hidden"><span className="mr-1.5 font-semibold text-foreground">{land.code}</span>{land.name}</span>)}
        {d.schulferien.laender.length > 0 && <span><span className="mr-1.5 inline-block size-3 rounded-sm bg-foreground/10 align-[-1px]" />Schulferien{d.schulferien.laender.length > 1 && ", dunkler = in mehreren Ländern"}</span>}
        <span><span className="mr-1.5 inline-block size-3 rounded-sm bg-warn/25 align-[-1px]" />Urlaubssperre</span>
        <span><span className="mr-1.5 inline-block size-3 rounded-sm bg-foreground/20 align-[-1px]" />Feiertag</span>
        {stufe !== "jahr" && <span><span className={cn("mr-1.5 inline-block size-3 rounded-sm border border-[var(--linie)] align-[-1px]", WOCHENENDE)} />Wochenende</span>}
        <span><span className="mr-1.5 inline-block size-3 rounded-sm border border-dashed border-foreground align-[-1px]" />beantragt</span>
        {stufe !== "jahr" && <span>Freien Tag anklicken, um eine Abwesenheit einzutragen</span>}
      </div>
      <AbsenceForm open={!!editing} onOpenChange={(v) => !v && setEditing(null)} absence={editing} />
    </section>
  );
}
