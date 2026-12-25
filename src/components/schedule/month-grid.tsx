"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Moon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorMessage, json } from "@/components/workforce/client";
import { berlinDate, isoWeek } from "@/lib/berlin";
import type { FerienAnzeige } from "@/lib/schulferien";
import { monatAm, monatText, planPfad, wocheAm, wocheText } from "@/lib/plan-zeitraum";
import { dayNames } from "@/lib/utils/calendar";
import { cn } from "@/lib/utils";
import type { ShiftData } from "@/types/schedule";
import { BesetzungsBand, useBesetzung, type BesetzungAnzeige } from "./besetzungskurve";
import { BranchIssues } from "./branch-issues";
import { FerienHinweis, FerienWoche } from "./ferien-streifen";
import { MonthPrint } from "./month-print";
import { Kennwert, PlanLaden, PlanLeiste } from "./plan-leiste";
import { TAG_ABSTAND, usePlanFilter, useSprungZumTag } from "./plan-rahmen";
import { PrintButton } from "./print-button";
import { ShiftDialog } from "./shift-dialog";
import { plaetzeFehlen, UNBESETZT_RAHMEN, UNBESETZT_TEXT } from "./unbesetzt";

type MonthDay = { date: string; weekday: number; isToday: boolean; shifts: ShiftData[]; continuations: ShiftData[]; missing: number };
export type MonthPlan = {
  branch: { id: string; name: string; address: string | null; meetingPoint: string | null; isActive: boolean };
  month: string;
  first: string;
  last: string;
  today: string;
  days: MonthDay[];
  weeks: { year: number; weekNumber: number; scheduleId: string | null; isPublic: boolean | null; shifts: number }[];
  totals: { shifts: number; missing: number; draftShifts: number };
  access: { planner: boolean; edit: boolean; publish: boolean; handleRequests: boolean; manageIssues: boolean; viewTime: boolean };
  issuesOpen: number | null;
  schulferien: FerienAnzeige;
};

function weekHref(date: string, standort: string, tag?: string) {
  return planPfad("flexible", wocheText(wocheAm(date)), { standort, tag });
}
/** Wochenplan mit Sprung zum Tag; auf dem Handy stehen die Tage untereinander. */
function dayHref(date: string, standort: string) {
  return weekHref(date, standort, date);
}
function names(shift: ShiftData) {
  return shift.bookings.map((b) => b.user.firstName + " " + b.user.lastName.charAt(0) + "." + (b.unavailable ? " fällt aus" : "")).join(", ");
}

/**
 * Monatsdienstplan eines Standorts. Tage und Zeiten gelten in Europe/Berlin;
 * Nachtschichten stehen an ihrem Beginn und reichen sichtbar in den
 * Folgetag. Fehlende Plaetze zaehlen wirksame Zuweisungen.
 */
export function MonthGrid({ month, year, standort }: { month: number; year: number; standort: string }) {
  const apiMonth = year + "-" + String(month).padStart(2, "0");
  const { filter, setzeFilter } = usePlanFilter();
  const nurOffen = filter.nurOffen;
  const [openShiftId, setOpenShiftId] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ["branch-month", standort, apiMonth],
    queryFn: () => json<MonthPlan>(`/api/branches/${standort}/month?monat=${apiMonth}`),
  });
  const plan = query.data;
  useSprungZumTag(!!plan);
  const besetzung = useBesetzung({ branchId: standort, von: plan?.first ?? "", bis: plan?.last ?? "", aktiv: !!plan?.access.planner && plan.totals.shifts > 0 });

  const rows = useMemo(() => {
    if (!plan) return [];
    const cells: (MonthDay | null)[] = [...Array(plan.days[0].weekday - 1).fill(null), ...plan.days];
    while (cells.length % 7) cells.push(null);
    const result: (MonthDay | null)[][] = [];
    for (let i = 0; i < cells.length; i += 7) result.push(cells.slice(i, i + 7));
    return result;
  }, [plan]);

  if (query.error) return <div className="pt-4"><ErrorMessage error={query.error} /></div>;
  if (!plan) return <PlanLaden />;

  const sichtbar = (s: ShiftData) => !nurOffen || (s.missing ?? 0) > 0;
  const openShift = plan.days.flatMap((d) => [...d.continuations, ...d.shifts]).find((s) => s.id === openShiftId);
  const offeneTage = plan.days.filter((d) => d.missing > 0);

  return (
    <>
      <PlanLeiste>
        <div className="flex flex-wrap items-center gap-y-1 divide-x divide-border">
          <Kennwert zahl={plan.totals.shifts} label="Schichten" />
          <Kennwert zahl={plan.totals.missing} label="unbesetzt" warnung />
          {plan.access.planner && <Kennwert zahl={plan.totals.draftShifts} label="im Entwurf" />}
          {plan.issuesOpen !== null && <Kennwert zahl={plan.issuesOpen} label={plan.issuesOpen === 1 ? "offene Meldung" : "offene Meldungen"} />}
        </div>
        {plan.branch.address && <p className="hidden text-[12.5px] text-muted-foreground xl:block">{plan.branch.address}</p>}
        <Button size="sm" variant={nurOffen ? "default" : "outline"} className="ml-auto" aria-pressed={nurOffen} onClick={() => setzeFilter({ nurOffen: !nurOffen })} disabled={!offeneTage.length && !nurOffen}>
          Nur offene Plätze
        </Button>
        <PrintButton disabled={plan.totals.shifts === plan.totals.draftShifts} title={plan.totals.draftShifts ? "Gedruckt werden nur veröffentlichte Wochen" : undefined} />
      </PlanLeiste>

      <MonthPrint plan={plan} />
      {besetzung.fehler && <p className="mb-4 text-[13px] text-destructive print:hidden">Die Besetzungskurven konnten nicht geladen werden.</p>}
      <div className="space-y-4 print:hidden">
        {plan.totals.shifts === 0 && !plan.days[0].continuations.length ? (
          <div className="app-panel p-6 text-[14px] text-muted-foreground">
            {plan.access.planner ? "In diesem Monat sind keine Schichten geplant." : "Für diesen Monat ist noch kein Dienstplan veröffentlicht."}
            {plan.access.edit && plan.branch.isActive && (
              <> <Link className="font-medium text-primary underline-offset-4 hover:underline" href={weekHref(plan.first, standort)}>Im Wochenplan anlegen</Link></>
            )}
          </div>
        ) : nurOffen && !offeneTage.length ? (
          <div className="app-panel p-6 text-[14px] text-muted-foreground">In diesem Monat sind alle Plätze besetzt.</div>
        ) : null}

        {/* Kalender ab Tablet */}
        <div className="app-panel hidden overflow-hidden md:block">
          <div className="grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] app-panel-kopf border-b">
            <div className="px-2 py-2 text-[11px] font-semibold text-muted-foreground">KW</div>
            {dayNames.map((name) => (
              <div key={name} className="border-l px-2 py-2 text-[12px] font-semibold text-muted-foreground">{name}</div>
            ))}
          </div>
          {rows.map((row, index) => {
            const firstDate = row.find(Boolean)!.date;
            const w = isoWeek(firstDate);
            const week = plan.weeks.find((x) => x.year === w.year && x.weekNumber === w.weekNumber);
            return (
              <div key={index} className="border-t first:border-t-0">
              <FerienWoche anzeige={plan.schulferien} tage={row.map((day) => day?.date ?? null)} />
              <div className="grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]">
                <div className="px-2 py-2 text-[11px] leading-tight text-muted-foreground">
                  <Link href={weekHref(firstDate, standort)} className="tabular font-semibold text-foreground hover:underline">{w.weekNumber}</Link>
                  {plan.access.planner && week?.isPublic === false && week.shifts > 0 && <p className="mt-1">Entwurf</p>}
                </div>
                {row.map((day, i) => day ? <DayCell key={day.date} day={day} plan={plan} standort={standort} sichtbar={sichtbar} onOpen={setOpenShiftId} besetzung={besetzung.anzeige} /> : <div key={"leer" + i} className="border-l app-vertieft" />)}
              </div>
              </div>
            );
          })}
        </div>

        {/* Tagesliste auf dem Handy */}
        <div className="space-y-2 md:hidden">
          {plan.days.filter((d) => d.shifts.some(sichtbar) || (!nurOffen && (d.continuations.length || besetzung.anzeige?.tage?.get(d.date)?.luecken.length))).map((day) => (
            <div key={day.date} data-tag={day.date} className={cn("app-panel overflow-hidden", TAG_ABSTAND, day.isToday && "border-primary/50")}>
              <Link href={dayHref(day.date, standort)} className="app-panel-kopf flex items-baseline justify-between gap-2 border-b px-4 py-2">
                <span className="text-[13px] font-semibold">{dayNames[day.weekday - 1]} {day.date.slice(8)}.{day.date.slice(5, 7)}.{day.isToday && <span className="ml-1.5 text-[11px] font-medium text-primary">heute</span>}</span>
                <FerienHinweis anzeige={plan.schulferien} date={day.date} />
                {day.missing > 0 && <span className="text-[12px] font-medium text-destructive"><AlertTriangle className="mr-1 inline size-3 align-[-1px]" />{day.missing} offen</span>}
              </Link>
              <BesetzungsBand anzeige={besetzung.anzeige} date={day.date} className="h-10 px-4 py-2.5" />
              <ul className="divide-y divide-[var(--linie-fein)]">
                {day.continuations.map((s) => <ShiftLine key={"f" + s.id} shift={s} standort={standort} onOpen={setOpenShiftId} fortsetzung />)}
                {day.shifts.filter(sichtbar).map((s) => <ShiftLine key={s.id} shift={s} standort={standort} onOpen={setOpenShiftId} planner={plan.access.planner} />)}
              </ul>
            </div>
          ))}
        </div>

        {plan.access.manageIssues && <BranchIssues branchId={plan.branch.id} />}
        {besetzung.dialog}
        {openShift && <ShiftDialog key={openShift.id} shift={openShift} weekHref={dayHref(openShift.date ?? plan.first, standort)} onClose={() => setOpenShiftId(null)} />}
      </div>
    </>
  );
}

/** Wer die Schicht bearbeiten darf, oeffnet sie direkt; alle anderen kommen zum Wochenplan des Tages. */
function ShiftEntry({ shift, standort, onOpen, className, title, children }: { shift: ShiftData; standort: string; onOpen: (id: string) => void; className: string; title?: string; children: React.ReactNode }) {
  const style = cn("w-full text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset", className);
  return shift.can?.edit
    ? <button type="button" className={cn("cursor-pointer", style)} title={title} data-shift={shift.id} aria-haspopup="dialog" onClick={() => onOpen(shift.id)}>{children}</button>
    : <Link href={dayHref(shift.date!, standort)} className={style} title={title}>{children}</Link>;
}

function DayCell({ day, plan, standort, sichtbar, onOpen, besetzung }: { day: MonthDay; plan: MonthPlan; standort: string; sichtbar: (s: ShiftData) => boolean; onOpen: (id: string) => void; besetzung: BesetzungAnzeige | null }) {
  const shifts = day.shifts.filter(sichtbar);
  return (
    <div data-tag={day.date} className={cn("min-h-[7.5rem] border-l p-1.5", TAG_ABSTAND, day.isToday ? "bg-[var(--flaeche-heute)]" : "bg-card")}>
      <Link href={dayHref(day.date, standort)} className="flex items-baseline justify-between gap-1 rounded-sm px-0.5 hover:bg-muted" title="Im Wochenplan öffnen">
        <span className={cn("tabular text-[13px] font-semibold", day.isToday && "rounded-full bg-primary px-1.5 text-primary-foreground")}>{Number(day.date.slice(8))}</span>
        {day.missing > 0 && (
          <span className="flex items-center gap-0.5 text-[11px] font-medium text-destructive">
            <AlertTriangle className="size-3" />
            {day.missing} offen
          </span>
        )}
      </Link>
      <BesetzungsBand anzeige={besetzung} date={day.date} />
      <div className="mt-1 space-y-1">
        {day.continuations.map((s) => (
          <ShiftEntry key={"f" + s.id} shift={s} standort={standort} onOpen={onOpen} className="block rounded-[6px] border border-dashed px-1.5 py-0.5 text-[11px] text-muted-foreground hover:border-foreground/40" title={"Fortsetzung vom Vortag: " + s.shiftFrom + "–" + s.shiftTo}>
            <Moon className="mr-1 inline size-3 align-[-2px]" />bis {s.shiftTo} · {s.title || "Schicht"}
          </ShiftEntry>
        ))}
        {shifts.map((s) => {
          const fehlt = s.missing ?? 0;
          return (
            <ShiftEntry
              key={s.id}
              shift={s}
              standort={standort}
              onOpen={onOpen}
              className={cn(
                "block rounded-[6px] border px-1.5 py-1 text-[11px] leading-snug hover:border-foreground/40",
                fehlt > 0 ? UNBESETZT_RAHMEN : "bg-[var(--flaeche-vertieft)]",
                s.isPublic === false && "border-dashed"
              )}
              title={[s.shiftFrom + "–" + s.shiftTo + (s.endsNextDay ? " (endet am Folgetag)" : ""), s.title, names(s)].filter(Boolean).join(" · ")}
            >
              <div className="flex items-baseline justify-between gap-1">
                <span className="tabular font-semibold">{s.shiftFrom}–{s.shiftTo}{s.endsNextDay && <span className="font-normal text-muted-foreground"> +1</span>}</span>
                <span className={cn("tabular", fehlt > 0 ? "font-medium text-destructive" : "text-muted-foreground")}>
                  {Math.max(0, s.maxEmployees - fehlt)}/{s.maxEmployees}
                </span>
              </div>
              {s.title && <div className="truncate text-muted-foreground">{s.title}</div>}
              {s.bookings.length > 0 && <div className="truncate">{names(s)}</div>}
              {fehlt > 0 && <div className={UNBESETZT_TEXT}>{plaetzeFehlen(fehlt)}</div>}
              {plan.access.planner && s.isPublic === false && <div className="text-muted-foreground">Entwurf</div>}
            </ShiftEntry>
          );
        })}
      </div>
    </div>
  );
}

function ShiftLine({ shift, standort, onOpen, planner = false, fortsetzung = false }: { shift: ShiftData; standort: string; onOpen: (id: string) => void; planner?: boolean; fortsetzung?: boolean }) {
  const fehlt = shift.missing ?? 0;
  return (
    <li><ShiftEntry shift={shift} standort={standort} onOpen={onOpen} className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2 text-[13px] hover:bg-muted">
      <span className="tabular font-semibold">
        {fortsetzung ? "bis " + shift.shiftTo : shift.shiftFrom + "–" + shift.shiftTo}
        {!fortsetzung && shift.endsNextDay && <span className="font-normal text-muted-foreground"> (+1)</span>}
      </span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">
        {fortsetzung ? "Fortsetzung vom Vortag · " : ""}{shift.title || "Schicht"}{shift.bookings.length ? " · " + names(shift) : ""}
      </span>
      {!fortsetzung && (
        <span className={cn("tabular text-[12px]", fehlt > 0 ? "font-medium text-destructive" : "text-muted-foreground")}>
          {Math.max(0, shift.maxEmployees - fehlt)}/{shift.maxEmployees}{fehlt > 0 ? " · " + plaetzeFehlen(fehlt) : ""}
        </span>
      )}
      {planner && shift.isPublic === false && !fortsetzung && <span className="text-[12px] text-muted-foreground">Entwurf</span>}
    </ShiftEntry></li>
  );
}

/** Sprungziel von der Startseite: Monat des ersten Tages mit offenen Plaetzen. */
export function monthLinkForOpen(branchId: string, openDays: string[]) {
  const date = openDays[0] ?? berlinDate();
  return planPfad("month", monatText(monatAm(date)), { standort: branchId }) + (openDays.length ? "&offen=1" : "");
}
