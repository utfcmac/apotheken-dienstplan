"use client";

import Link from "next/link";
import { Download, MoreHorizontal, Plus, Printer, Table2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { monatZurWoche, planPfad, wocheText } from "@/lib/plan-zeitraum";
import type { ScheduleAccess, ScheduleData } from "@/types/schedule";
import { Kennwert, PlanLeiste } from "./plan-leiste";
import { AutoPlan, CopyWeek } from "./week-tools";
import { BriefingButton, DivisionFilter, OptionsMenu, VisibilityToggle } from "./schedule-options";
import { TakeoverFilter } from "./takeover";

interface ScheduleToolbarProps {
  weekNumber: number;
  year: number;
  standort: string;
  schedule: ScheduleData | null;
  access?: ScheduleAccess;
  divisionFilter: string | null;
  onDivisionFilterChange: (divisionId: string | null) => void;
  onlyRequested: boolean;
  onOnlyRequestedChange: (enabled: boolean) => void;
  requestCount: number;
  /** Nur gesetzt, wenn neue Schichten an diesem Standort erlaubt sind. */
  onAddShift?: () => void;
}

/**
 * Lage der Woche und Werkzeuge der Planung. Werkzeuge erscheinen nur mit dem
 * passenden Recht - geprueft wird trotzdem auf dem Server.
 */
export function ScheduleToolbar({
  weekNumber,
  year,
  standort,
  schedule,
  access,
  divisionFilter,
  onDivisionFilterChange,
  onlyRequested,
  onOnlyRequestedChange,
  requestCount,
  onAddShift,
}: ScheduleToolbarProps) {
  const woche = wocheText({ weekNumber, year });
  const monat = monatZurWoche({ weekNumber, year });
  const shifts = schedule?.shifts ?? [];
  const offenePlätze = shifts.reduce((summe, shift) => summe + (shift.missing ?? Math.max(0, shift.maxEmployees - (shift.occupiedCount ?? shift.bookings.length))), 0);
  const fehlendeBestätigungen = shifts.reduce((summe, shift) => summe + shift.bookings.filter((b) => !b.confirmedAt).length, 0);

  return (
    // Am Rechner bleibt die Leiste unter dem Plankopf stehen, auf dem Handy scrollt sie mit.
    <PlanLeiste className="mb-4 border-b bg-background lg:sticky lg:top-[calc(var(--kopf-hoehe)+var(--plan-kopf-hoehe))] lg:z-10 lg:-mx-8 lg:px-8">
      <div className="flex flex-wrap items-center divide-x divide-border">
        <span className="flex items-center gap-1.5 pr-3 text-[12.5px] font-medium">
          <span aria-hidden="true" className={cn("size-1.5 rounded-full", schedule?.isPublic ? "bg-[var(--service)]" : "bg-muted-foreground")} />
          {schedule?.isPublic ? "Veröffentlicht" : access?.planner ? "Entwurf" : "Noch nicht veröffentlicht"}
        </span>
        <Kennwert zahl={shifts.length} label="Schichten" />
        <Kennwert zahl={offenePlätze} label="unbesetzt" warnung />
        {access?.planner && <Kennwert zahl={fehlendeBestätigungen} label="unbestätigt" />}
        {requestCount > 0 && <Kennwert zahl={requestCount} label={requestCount === 1 ? "Anfrage" : "Anfragen"} />}
      </div>

      {schedule?.id && (
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <DivisionFilter scheduleId={schedule.id} divisionFilter={divisionFilter} onDivisionFilterChange={onDivisionFilterChange} />
          {access?.handleRequests && <TakeoverFilter enabled={onlyRequested} onToggle={onOnlyRequestedChange} count={requestCount} />}
          {access?.publish && <VisibilityToggle scheduleId={schedule.id} isPublic={schedule.isPublic} />}
          {access?.edit && shifts.length > 0 && <CopyWeek scheduleId={schedule.id} />}
          {access?.edit && offenePlätze > 0 && <AutoPlan scheduleId={schedule.id} />}
          {onAddShift && (
            <Button size="sm" className="gap-1.5" onClick={onAddShift}>
              <Plus className="size-3.5" />
              Schicht hinzufügen
            </Button>
          )}

          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="icon-sm" aria-label="Weitere Aktionen" title="Weitere Aktionen">
                <MoreHorizontal className="size-4" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-64 space-y-2 p-3">
              {access?.edit && (
                <>
                  <p className="app-label">Darstellung</p>
                  <OptionsMenu scheduleId={schedule.id} settingsLayout={schedule.settingsLayout} showTitle={schedule.showTitle} showPauses={schedule.showPauses} />
                </>
              )}
              {/* Die klassische Tabelle ist eine Darstellungsvariante der Planung. */}
              <Button variant="outline" size="sm" className="w-full justify-start gap-1.5" asChild>
                <Link href={planPfad("classic", woche, { standort })}>
                  <Table2 className="size-3.5" />
                  Klassische Tabelle
                </Link>
              </Button>
              <p className="app-label pt-1">Weitere Werkzeuge</p>
              <Button variant="outline" size="sm" className="w-full justify-start gap-1.5" asChild>
                <Link href={planPfad("employee", woche, { standort })}><Printer className="size-3.5" />Druckansicht</Link>
              </Button>
              <BriefingButton scheduleId={schedule.id} isManager={!!access?.edit} />
              {access?.viewTime && standort !== "ohne" && (
                <Button variant="outline" size="sm" className="w-full justify-start gap-1.5" asChild>
                  <a href={`/api/reporting/export?standort=${encodeURIComponent(standort)}&month=${monat.month}&year=${monat.year}`} download>
                    <Download className="size-3.5" />
                    Stunden {String(monat.month).padStart(2, "0")}/{monat.year} als CSV
                  </a>
                </Button>
              )}
            </PopoverContent>
          </Popover>
        </div>
      )}
    </PlanLeiste>
  );
}
