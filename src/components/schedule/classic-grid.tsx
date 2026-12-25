"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { berlinDate, weekDays } from "@/lib/berlin";
import { dayNames, formatDateShort } from "@/lib/utils/calendar";
import { cn } from "@/lib/utils";
import { planPfad, wocheText } from "@/lib/plan-zeitraum";
import { ErrorMessage } from "@/components/workforce/client";
import { PlanLaden, PlanLeiste } from "./plan-leiste";
import { plaetzeFehlen, UNBESETZT_TEXT } from "./unbesetzt";
import type { ScheduleData, ShiftData } from "@/types/schedule";

interface ClassicGridProps {
  weekNumber: number;
  year: number;
  /** Standort des Plans; ohne Angabe die zusammengefuehrte Sicht. */
  standort?: string | null;
}

/**
 * Traditional table-style schedule layout.
 * Rows = time-based shift groups, Columns = Mo-So.
 * Each cell shows booked employees for that shift on that day.
 */
export function ClassicGrid({ weekNumber, year, standort }: ClassicGridProps) {
  const weekDates = weekDays(year, weekNumber), todayDate = berlinDate();
  const { data, isLoading, error } = useQuery<{ schedule: ScheduleData }>({
    queryKey: ["schedule", weekNumber, year, standort ?? "alle"],
    queryFn: async () => {
      const res = await fetch(`/api/schedules?kw=${weekNumber}&year=${year}${standort ? "&standort=" + encodeURIComponent(standort) : ""}`);
      if (!res.ok) throw new Error("Fehler beim Laden der Schichten");
      return res.json();
    },
  });

  const schedule = data?.schedule ?? null;
  const shifts = schedule?.shifts ?? [];

  // Group shifts into unique time slots (shiftFrom-shiftTo)
  const { timeSlots, grid } = useMemo(() => {
    // Zeilen je Zeitfenster; in der zusammengefuehrten Sicht zusaetzlich je Standort.
    const slotOf = (s: ShiftData) => `${s.shiftFrom}-${s.shiftTo}${standort ? "" : "|" + (s.branch?.id ?? "")}`;
    // Collect unique time slots
    const slotMap = new Map<
      string,
      { from: string; to: string; divisionColor: string; divisionTitle: string; branchName: string }
    >();
    for (const shift of shifts) {
      const key = slotOf(shift);
      if (!slotMap.has(key)) {
        slotMap.set(key, {
          from: shift.shiftFrom,
          to: shift.shiftTo,
          divisionColor: shift.division?.color ?? "#94a3b8",
          divisionTitle: shift.division?.title ?? "",
          branchName: standort ? "" : shift.branch?.name ?? "",
        });
      }
    }

    // Sort by start time
    const sortedSlots = Array.from(slotMap.entries()).sort(([, a], [, b]) =>
      a.from.localeCompare(b.from) || a.to.localeCompare(b.to) || a.branchName.localeCompare(b.branchName, "de")
    );

    // Build grid: for each slot+day, find matching shifts
    const gridData: Record<string, ShiftData[]> = {};
    for (const [key] of sortedSlots) {
      for (let day = 1; day <= 7; day++) {
        const cellKey = `${key}:${day}`;
        gridData[cellKey] = shifts.filter((s) => slotOf(s) === key && s.dayOfWeek === day);
      }
    }

    return {
      timeSlots: sortedSlots.map(([key, val]) => ({ key, ...val })),
      grid: gridData,
    };
  }, [shifts, standort]);

  if (isLoading) {
    return <PlanLaden />;
  }

  if (error) return <div className="pt-4"><ErrorMessage error={error} /></div>;

  const leiste = (
    <PlanLeiste>
      <p className="text-[13px] font-medium">Klassische Tabelle</p>
      <Button variant="outline" size="sm" className="ml-auto" asChild>
        <Link href={planPfad("flexible", wocheText({ weekNumber, year }), { standort })}>Zurück zur Planung</Link>
      </Button>
    </PlanLeiste>
  );

  if (timeSlots.length === 0) {
    return (
      <>
        {leiste}
        <div className="app-panel flex items-center justify-center py-16 text-muted-foreground">
          Keine Schichten in dieser Woche
        </div>
      </>
    );
  }

  return (
    <>
      {leiste}
      <div className="app-panel @container overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="app-panel-kopf">
              <th className="border-r px-3 py-2 text-left text-xs font-semibold text-muted-foreground w-32">
                Schicht
              </th>
              {weekDates.map((date, idx) => {
                const today = date === todayDate;
                return (
                  <th
                    key={idx}
                    className={cn(
                      "border-r last:border-r-0 px-3 py-2 text-center text-xs font-semibold min-w-[120px] @min-[660px]:min-w-0",
                      today && "bg-[var(--flaeche-heute)] text-primary"
                    )}
                  >
                    <div>{dayNames[idx]}</div>
                    <div className="text-[10px] text-muted-foreground font-normal">
                      {formatDateShort(date)}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {timeSlots.map((slot) => (
              <tr key={slot.key} className="border-t hover:bg-muted/10 transition-colors">
                {/* Time slot label */}
                <td className="border-r px-3 py-2 align-top">
                  <div className="flex items-center gap-2">
                    <span
                      className="size-2 rounded-full shrink-0"
                      style={{ backgroundColor: slot.divisionColor }}
                    />
                    <div>
                      <div className="text-xs font-medium">
                        {slot.from}–{slot.to}
                      </div>
                      {slot.branchName && (
                        <div className="text-[10px] text-muted-foreground truncate max-w-[100px]">{slot.branchName}</div>
                      )}
                      {slot.divisionTitle && (
                        <div
                          className="text-[10px] truncate max-w-[100px]"
                          style={{ color: slot.divisionColor }}
                        >
                          {slot.divisionTitle}
                        </div>
                      )}
                    </div>
                  </div>
                </td>

                {/* Day cells */}
                {Array.from({ length: 7 }, (_, dayIdx) => {
                  const day = dayIdx + 1;
                  const cellKey = `${slot.key}:${day}`;
                  const cellShifts = grid[cellKey] ?? [];
                  const today = weekDates[dayIdx] === todayDate;

                  return (
                    <td
                      key={day}
                      className={cn(
                        "border-r last:border-r-0 px-2 py-1.5 align-top min-w-[120px] @min-[660px]:min-w-0",
                        today && "bg-primary/[0.03]"
                      )}
                    >
                      {cellShifts.length === 0 ? (
                        <span className="text-[10px] text-muted-foreground/40">--</span>
                      ) : (
                        <div className="space-y-0.5">
                          {cellShifts.flatMap((shift) =>
                            shift.bookings.length > 0 ? [
                              ...shift.bookings.map((booking) => (
                                <div
                                  key={booking.id}
                                  className="text-[11px]"
                                >
                                  <span className={cn(booking.unavailable && "line-through")}>{booking.user.firstName} {booking.user.lastName}</span>
                                  {booking.unavailable && <span className="block font-medium text-destructive">fällt aus</span>}
                                  {booking.stepsIn && !booking.unavailable && <span className="block text-muted-foreground">springt ein</span>}
                                </div>
                              )),
                              (shift.missing ?? 0) > 0 && (
                                <div key={shift.id + "offen"} className={cn("text-[11px]", UNBESETZT_TEXT)}>{plaetzeFehlen(shift.missing ?? 0)}</div>
                              ),
                            ] : (
                              <div key={shift.id} className={cn("text-[11px]", UNBESETZT_TEXT)}>{plaetzeFehlen(shift.missing ?? shift.maxEmployees)}</div>
                            )
                          )}
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
