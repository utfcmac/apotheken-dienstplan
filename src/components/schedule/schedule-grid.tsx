"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { format, isToday } from "date-fns";
import { dayNames, formatDateShort } from "@/lib/utils/calendar";
import { useCurrentMember } from "@/lib/hooks/use-current-member";
import { weekDate } from "@/lib/berlin";
import { cn } from "@/lib/utils";
import { json } from "@/components/workforce/client";
import { BesetzungsKurve, useBesetzung } from "./besetzungskurve";
import { PlanChecks } from "./plan-checks";
import { PlanLaden } from "./plan-leiste";
import { TAG_ABSTAND, usePlanFilter, useSprungZumTag } from "./plan-rahmen";
import { ScheduleToolbar } from "./schedule-toolbar";
import { ShiftCard } from "./shift-card";
import { ShiftForm } from "./shift-form";
import { EmployeeNav } from "./employee-nav";
import type { WishRequest } from "./wish-plan";
import type { ScheduleResponse, ShiftData } from "@/types/schedule";

interface ScheduleGridProps {
  weekNumber: number;
  year: number;
  weekDates: Date[];
  /** Standort-ID oder "ohne" (Altbestand, nur Admins) */
  standort: string;
}

export function ScheduleGrid({ weekNumber, year, weekDates, standort }: ScheduleGridProps) {
  const { data: member } = useCurrentMember();

  const { filter, setzeFilter } = usePlanFilter();
  const divisionFilter = filter.bereich;

  // Wochenplan dieses Standorts - mit den Rechten der angemeldeten Person
  const { data, isLoading, error } = useQuery<ScheduleResponse>({
    queryKey: ["schedule", weekNumber, year, standort],
    queryFn: () => json<ScheduleResponse>(`/api/schedules?kw=${weekNumber}&year=${year}&standort=${encodeURIComponent(standort)}`),
    retry: false,
  });

  const schedule = data?.schedule ?? null;
  const access = data?.access;
  const branch = data?.branch ?? null;
  const scheduleId = schedule?.id ?? "";
  const shifts = useMemo(() => schedule?.shifts ?? [], [schedule]);
  const layout = schedule?.settingsLayout ?? "LAYOUT_1";
  const showTitle = schedule?.showTitle ?? true;
  const showPauses = schedule?.showPauses ?? true;
  const canEdit = !!access?.edit;
  // Wie die Hinweise zum Plan: nur fuer die Planung und erst, wenn etwas geplant ist.
  const besetzung = useBesetzung({ branchId: branch?.id ?? "", von: weekDate(year, weekNumber), bis: weekDate(year, weekNumber, 7), aktiv: !!access?.planner && !!branch && shifts.length > 0 });
  const canAdd = canEdit && (standort === "ohne" ? false : !!branch?.plannable);

  // Antraege zu diesem Plan (die API liefert nur, was sichtbar ist)
  const { data: wishData } = useQuery<{ requests: WishRequest[] }>({
    queryKey: ["mod-requests", scheduleId],
    queryFn: async () => {
      const res = await fetch(`/api/mod-requests?scheduleId=${scheduleId}`);
      if (!res.ok) return { requests: [] };
      return res.json();
    },
    enabled: !!scheduleId,
  });

  const wishRequests = useMemo(() => wishData?.requests ?? [], [wishData]);
  const openWishCount = wishRequests.filter((r) => r.state === "OPEN" && r.can?.decide).length;
  // Der Filter gilt auch in anderen Wochen; ohne Anfragen oder ohne Schicht der Person greift er dort nicht.
  const wishFilterEnabled = filter.nurWuensche && openWishCount > 0;
  const selectedEmployeeId = shifts.some((s) => s.bookings.some((b) => b.userId === filter.person)) ? filter.person : null;

  const wishByShift = useMemo(() => {
    const map = new Map<string, WishRequest[]>();
    for (const req of wishRequests) {
      const existing = map.get(req.shiftId) ?? [];
      existing.push(req);
      map.set(req.shiftId, existing);
    }
    return map;
  }, [wishRequests]);

  // Eigene Antraege der angemeldeten Person
  const userWishMap = useMemo(() => {
    const map = new Map<string, WishRequest>();
    const userId = member?.user?.id;
    if (!userId) return map;
    for (const req of wishRequests) {
      if (req.userId === userId) map.set(req.shiftId, req);
    }
    return map;
  }, [wishRequests, member?.user?.id]);

  // Group shifts by dayOfWeek, applying division filter and wish filter
  const shiftsByDay = useMemo(() => {
    let filtered = divisionFilter ? shifts.filter((s) => s.divisionId === divisionFilter) : shifts;
    if (wishFilterEnabled) {
      filtered = filtered.filter((s) => (wishByShift.get(s.id) ?? []).some((r) => r.state === "OPEN"));
    }
    const grouped: Record<number, ShiftData[]> = {};
    for (let d = 1; d <= 7; d++) grouped[d] = [];
    for (const shift of filtered) grouped[shift.dayOfWeek]?.push(shift);
    for (const day of Object.keys(grouped)) grouped[Number(day)].sort((a, b) => a.shiftFrom.localeCompare(b.shiftFrom));
    return grouped;
  }, [shifts, divisionFilter, wishFilterEnabled, wishByShift]);

  // Neue Schichten landen auf dem heutigen Wochentag, sonst auf Montag.
  const ersterTagDerWoche = useMemo(() => {
    const heute = weekDates.findIndex((d) => isToday(d));
    return heute >= 0 ? heute + 1 : 1;
  }, [weekDates]);

  // Dialog state
  const [formOpen, setFormOpen] = useState(false);
  const [formDay, setFormDay] = useState(1);
  const [editingShift, setEditingShift] = useState<ShiftData | null>(null);

  function handleAddShift(dayOfWeek: number) {
    setEditingShift(null);
    setFormDay(dayOfWeek);
    setFormOpen(true);
  }

  function handleEditShift(shift: ShiftData) {
    setEditingShift(shift);
    setFormDay(shift.dayOfWeek);
    setFormOpen(true);
  }

  // Aus dem Monatsplan und ueber "Heute" (nur Handy: dort stehen die Tage untereinander).
  useSprungZumTag(!!scheduleId);

  if (isLoading) return <PlanLaden />;

  if (error || !data) {
    return (
      <div className="app-panel mt-4 space-y-2 p-5 text-[14px]">
        <p>Dieser Standortplan ist für dich nicht freigegeben oder existiert nicht.</p>
        <Link href="/schedule/month" className="font-medium text-primary underline-offset-4 hover:underline">Standort wählen</Link>
      </div>
    );
  }

  return (
    <>
      <ScheduleToolbar
        weekNumber={weekNumber}
        year={year}
        standort={standort}
        schedule={schedule}
        access={access}
        divisionFilter={divisionFilter}
        onDivisionFilterChange={(bereich) => setzeFilter({ bereich })}
        wishFilterEnabled={wishFilterEnabled}
        onWishFilterChange={(nurWuensche) => setzeFilter({ nurWuensche })}
        openWishCount={openWishCount}
        onAddShift={canAdd ? () => handleAddShift(ersterTagDerWoche) : undefined}
      />

      {canEdit && branch && !branch.plannable && (
        <p className="mb-4 rounded-[var(--radius)] border border-warn/40 bg-warn/[0.06] px-3 py-2 text-[13px]">
          Dieser Standort ist inaktiv. Neue Schichten sind nicht möglich.
        </p>
      )}
      {standort === "ohne" && (
        <p className="mb-4 rounded-[var(--radius)] border border-warn/40 bg-warn/[0.06] px-3 py-2 text-[13px]">
          Altbestand ohne Standort: Diese Schichten sind nur für die Administration sichtbar. Beim Bearbeiten einen Standort wählen, um sie zuzuordnen.
        </p>
      )}

      {access?.planner && scheduleId && shifts.length > 0 && <PlanChecks scheduleId={scheduleId} />}

      {besetzung.fehler && <p className="mb-4 text-[13px] text-destructive">Die Besetzungskurven konnten nicht geladen werden.</p>}

      {/* Employee filter bar */}
      {shifts.some((s) => s.bookings.length) && (
        <div className="mb-4">
          <EmployeeNav shifts={shifts} selectedEmployeeId={selectedEmployeeId} onSelectEmployee={(person) => setzeFilter({ person })} />
        </div>
      )}

      {/* Planungsflaeche: ein Board, sieben Spalten, Haarlinien dazwischen */}
        <div className="app-panel hidden overflow-hidden md:block">
          {/* Kopf, Kurve und Schichten liegen in gemeinsamen Zeilen: braucht ein Tag mehr Platz, beginnen trotzdem alle gleich hoch. */}
          <div className={cn("grid min-h-[19rem] grid-cols-7 divide-x divide-[var(--linie-fein)]", besetzung.anzeige ? "grid-rows-[auto_auto_1fr]" : "grid-rows-[auto_1fr]")}>
            {weekDates.map((date, index) => {
              const dayOfWeek = index + 1; // 1=Mo .. 7=So
              const dayShifts = shiftsByDay[dayOfWeek] ?? [];
              const heute = isToday(date);
              return (
                <div key={dayOfWeek} className={cn("grid grid-cols-[minmax(0,1fr)] grid-rows-subgrid", besetzung.anzeige ? "row-span-3" : "row-span-2")}>
                  <TagesKopf kuerzel={dayNames[index]} datum={formatDateShort(date)} anzahl={dayShifts.length} offen={offeneMenge(dayShifts)} heute={heute} />
                  <BesetzungsKurve anzeige={besetzung.anzeige} date={weekDate(year, weekNumber, dayOfWeek)} />
                  <div className={cn("space-y-2 p-2", heute ? "bg-[var(--flaeche-heute)]" : "app-vertieft")}>
                    {dayShifts.length === 0 && <p className="py-6 text-center text-[12px] text-muted-foreground">Keine Schichten</p>}
                    {dayShifts.map((shift) => (
                      <ShiftCard
                        key={shift.id}
                        shift={shift}
                        onEdit={handleEditShift}
                        canEdit={!!shift.can?.edit}
                        currentUserId={member?.user?.id}
                        highlightUserId={selectedEmployeeId}
                        layout={layout}
                        showTitle={showTitle}
                        showPauses={showPauses}
                        userWishRequest={userWishMap.get(shift.id) ?? null}
                      />
                    ))}
                    {canAdd && <SchichtHinzufuegen onClick={() => handleAddShift(dayOfWeek)} label="Schicht" />}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

      {/* Handy: ein Tag nach dem anderen, gleiche Kopfzeile */}
        <div className="space-y-3 md:hidden">
          {weekDates.map((date, index) => {
            const dayOfWeek = index + 1;
            const dayShifts = shiftsByDay[dayOfWeek] ?? [];
            const heute = isToday(date);
            return (
              <div key={dayOfWeek} data-tag={format(date, "yyyy-MM-dd")} className={cn("app-panel overflow-hidden", TAG_ABSTAND)}>
                <TagesKopf kuerzel={dayNames[index]} datum={formatDateShort(date)} anzahl={dayShifts.length} offen={offeneMenge(dayShifts)} heute={heute} breit />
                <BesetzungsKurve anzeige={besetzung.anzeige} date={weekDate(year, weekNumber, dayOfWeek)} />
                <div className={cn("space-y-2 p-3", heute ? "bg-[var(--flaeche-heute)]" : "app-vertieft")}>
                  {dayShifts.length === 0 && <p className="py-2 text-center text-[12px] text-muted-foreground">Keine Schichten</p>}
                  {dayShifts.map((shift) => (
                    <ShiftCard
                      key={shift.id}
                      shift={shift}
                      onEdit={handleEditShift}
                      canEdit={!!shift.can?.edit}
                      currentUserId={member?.user?.id}
                      highlightUserId={selectedEmployeeId}
                      layout={layout}
                      showTitle={showTitle}
                      showPauses={showPauses}
                      userWishRequest={userWishMap.get(shift.id) ?? null}
                    />
                  ))}
                  {canAdd && <SchichtHinzufuegen onClick={() => handleAddShift(dayOfWeek)} label="Schicht hinzufügen" />}
                </div>
              </div>
            );
          })}
        </div>

      {besetzung.dialog}

      {/* Shift Form Dialog */}
      {scheduleId && canEdit && (
        <ShiftForm open={formOpen} onOpenChange={setFormOpen} scheduleId={scheduleId} branchId={branch?.id ?? null} defaultDayOfWeek={formDay} shift={editingShift} />
      )}
    </>
  );
}

/** Wie viele Plaetze an diesem Tag noch offen sind (wirksame Zuweisungen). */
function offeneMenge(shifts: ShiftData[]): number {
  return shifts.reduce((summe, shift) => summe + (shift.missing ?? Math.max(0, shift.maxEmployees - (shift.occupiedCount ?? shift.bookings.length))), 0);
}

/**
 * Spaltenkopf des Boards: Tag, Datum und die Lage in einer Zeile.
 * Der heutige Tag traegt die dunkle Kante - keine zweite Auszeichnung.
 */
function TagesKopf({ kuerzel, datum, anzahl, offen, heute, breit = false }: { kuerzel: string; datum: string; anzahl: number; offen: number; heute: boolean; breit?: boolean }) {
  return (
    <div className={cn("relative border-b", breit ? "px-4 py-2.5" : "px-3 py-2", heute ? "bg-[var(--flaeche-heute)]" : "app-panel-kopf")}>
      {heute && <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[2px] bg-primary" />}
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-semibold tracking-[-0.01em]">
          {kuerzel}
          {heute && <span className="ml-1.5 text-[11px] font-medium text-primary">heute</span>}
        </span>
        <span className="tabular text-[12px] text-muted-foreground">{datum}</span>
      </div>
      <p className="tabular mt-0.5 text-[11px] text-muted-foreground">
        {anzahl} {anzahl === 1 ? "Schicht" : "Schichten"}
        {offen > 0 && <span className="font-medium text-destructive">{" · "}{offen} offen</span>}
      </p>
    </div>
  );
}

/** Ruhiger Platzhalter am Spaltenende statt einer weiteren Schaltflaeche. */
function SchichtHinzufuegen({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-center gap-1.5 rounded-[var(--radius)] border border-dashed border-border py-1.5 text-[12px] text-muted-foreground transition-colors hover:border-primary/60 hover:bg-card hover:text-foreground"
    >
      <Plus className="size-3.5" />
      {label}
    </button>
  );
}
