"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { berlinDate, weekDays } from "@/lib/berlin";
import { dayNames, formatDateShort } from "@/lib/utils/calendar";
import { cn, stundenText } from "@/lib/utils";
import { Kennwert, PlanLaden, PlanLeiste } from "./plan-leiste";
import { json, ErrorMessage } from "@/components/workforce/client";
import { isPlanner } from "@/components/layout/nav-config";
import { useCurrentMember } from "@/lib/hooks/use-current-member";
import { PrintButton } from "./print-button";
import { plaetzeFehlen, UNBESETZT_RAHMEN, UNBESETZT_TEXT } from "./unbesetzt";
import { planStunden, type PlanStunden } from "@/lib/plan-stunden";
import type { ScheduleData, ShiftData, BookingUser } from "@/types/schedule";

interface EmployeeGridProps {
  weekNumber: number;
  year: number;
  /** Standort des Plans; ohne Angabe die zusammengefuehrte Sicht. */
  standort?: string | null;
}

type EmployeeRow = {
  user: BookingUser;
  dayShifts: Record<number, ShiftData[]>;
  summe: PlanStunden;
};

function getInitials(firstName: string, lastName: string): string {
  return `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase();
}

/**
 * Employee-centric schedule view.
 * Rows = employees, Columns = Mo-So.
 * Each cell shows the employee's shift(s) for that day.
 */
export function EmployeeGrid({ weekNumber, year, standort }: EmployeeGridProps) {
  const weekDates = weekDays(year, weekNumber), todayDate = berlinDate();
  const { data, isLoading, error } = useQuery<{ schedule: ScheduleData }>({
    queryKey: ["schedule", weekNumber, year, standort ?? "alle"],
    queryFn: async () => {
      return json(`/api/schedules?kw=${weekNumber}&year=${year}${standort ? "&standort=" + encodeURIComponent(standort) : ""}`);
    },
  });

  const shifts = useMemo(() => data?.schedule?.shifts ?? [], [data]);

  // Build employee rows
  const employees = useMemo(() => {
    const userMap = new Map<string, EmployeeRow>(), summen = planStunden(shifts);

    for (const shift of shifts) {
      for (const booking of shift.bookings) {
        if (!userMap.has(booking.userId)) {
          userMap.set(booking.userId, {
            user: booking.user,
            dayShifts: { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [] },
            summe: summen.get(booking.userId)!,
          });
        }
        const row = userMap.get(booking.userId)!;
        row.dayShifts[shift.dayOfWeek].push(shift);
      }
    }

    // Sort by last name
    return Array.from(userMap.values()).sort((a, b) =>
      a.user.lastName.localeCompare(b.user.lastName)
    );
  }, [shifts]);

  const { data: me } = useCurrentMember();
  const nurEigene = !standort && !!me && !isPlanner(me.role);
  const unbesetzt = shifts.filter((s) => (s.missing ?? 0) > 0);

  if (isLoading) {
    return <PlanLaden />;
  }

  if (error) return <div className="pt-4"><ErrorMessage error={error} /></div>;

  const leiste = (
    <PlanLeiste>
      <div className="flex flex-wrap items-center divide-x divide-border">
        {nurEigene ? <Kennwert zahl={shifts.filter((s) => s.bookings.some((b) => b.userId === me.user.id)).length} label="eigene Schichten" /> : <>
          <Kennwert zahl={employees.length} label="eingeteilt" />
          <Kennwert zahl={shifts.length} label="Schichten" />
        </>}
        <Kennwert zahl={unbesetzt.reduce((summe, s) => summe + (s.missing ?? 0), 0)} label={nurEigene ? "offene Plätze" : "unbesetzt"} warnung />
      </div>
      <div className="ml-auto"><PrintButton /></div>
    </PlanLeiste>
  );

  if (employees.length === 0 && unbesetzt.length === 0) {
    return (
      <>
        {leiste}
        <div className="app-panel flex items-center justify-center py-16 text-muted-foreground">
          {standort ? "In dieser Woche ist noch niemand eingeteilt." : "In dieser Woche gibt es keine Einsätze für dich."}
        </div>
      </>
    );
  }

  return (
    <>
      {leiste}
      {/* Ab 660 px Platz passt die Woche samt Stunden ohne Schieben; bis 1000 px dafuer enger und ohne Kuerzel. */}
      <div className="app-panel @container overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="app-panel-kopf">
              <th className="border-r px-3 py-2 text-left text-xs font-semibold text-muted-foreground w-44 @min-[660px]:@max-[1000px]:w-auto @min-[660px]:@max-[1000px]:px-2">
                Mitarbeiter
              </th>
              {weekDates.map((date, idx) => {
                const today = date === todayDate;
                return (
                  <th
                    key={idx}
                    data-ziel={"tag-" + date}
                    className={cn(
                      "border-r px-1 py-2 text-center text-xs font-semibold min-w-[100px] @min-[660px]:min-w-0 print:min-w-0",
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
              <th className="px-3 py-2 text-center text-xs font-semibold text-muted-foreground w-20 @min-[660px]:@max-[1000px]:w-auto @min-[660px]:@max-[1000px]:px-1">
                Stunden
              </th>
            </tr>
          </thead>
          <tbody>
            {employees.map((emp) => (
              <tr key={emp.user.id} className="border-t hover:bg-muted/10 transition-colors">
                {/* Employee name */}
                <td className="border-r px-3 py-2 align-middle @min-[660px]:@max-[1000px]:px-2">
                  <div className="flex items-center gap-2">
                    <Avatar size="sm" className="@min-[660px]:@max-[1000px]:hidden">
                      <AvatarFallback className="text-[9px]">
                        {getInitials(emp.user.firstName, emp.user.lastName)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="text-xs font-medium truncate max-w-[120px] @min-[660px]:@max-[1000px]:whitespace-normal">
                      {emp.user.firstName} {emp.user.lastName}
                    </div>
                  </div>
                </td>

                {/* Day cells */}
                {Array.from({ length: 7 }, (_, dayIdx) => {
                  const day = dayIdx + 1;
                  const dayShifts = emp.dayShifts[day] ?? [];
                  const today = weekDates[dayIdx] === todayDate;

                  return (
                    <td
                      key={day}
                      className={cn(
                        "border-r px-2 py-1.5 align-middle text-center min-w-[100px] @min-[660px]:min-w-0 @min-[660px]:@max-[1000px]:px-0.5 print:min-w-0",
                        today && "bg-primary/[0.03]"
                      )}
                    >
                      {dayShifts.length === 0 ? (
                        <span className="text-[10px] text-muted-foreground/30">-</span>
                      ) : (
                        <div className="space-y-0.5">
                          {dayShifts.map((shift) => {
                            const buchung = shift.bookings.find((b) => b.userId === emp.user.id), faelltAus = !!buchung?.unavailable;
                            return (
                            <div
                              key={shift.id}
                              title={shift.branch?.name}
                              className="text-[11px] rounded bg-muted px-1.5 py-0.5 inline-block whitespace-nowrap"
                            >
                              {/* Bereichsfarbe als Punkt wie auf den Schichtkarten, Schrift bleibt lesbar. */}
                              {shift.division && <span aria-hidden="true" className="mr-1 inline-block size-1.5 rounded-full align-middle @min-[660px]:@max-[790px]:mx-auto @min-[660px]:@max-[790px]:mt-0.5 @min-[660px]:@max-[790px]:block print:[print-color-adjust:exact]" style={{ backgroundColor: shift.division.color }} />}
                              <span className={cn(faelltAus && "line-through")}>{shift.shiftFrom}–{shift.shiftTo}</span>{shift.kind === "NIGHT_DUTY" && <span className="block">Notdienst</span>}
                              {faelltAus && <span className="block font-medium text-destructive">fällt aus</span>}
                              {faelltAus && buchung?.hoursCount && <span className="block text-muted-foreground">Stunden zählen</span>}
                              {buchung?.stepsIn && !faelltAus && <span className="block text-muted-foreground">springt ein</span>}
                              {/* In der zusammengefuehrten Sicht steht der Standort dabei. */}
                              {!standort && shift.branch && (
                                <span className="block max-w-[110px] truncate @min-[660px]:@max-[790px]:max-w-[62px] text-[10px] text-muted-foreground">{shift.branch.name}</span>
                              )}
                            </div>
                            );
                          })}
                        </div>
                      )}
                    </td>
                  );
                })}

                {/* Total hours */}
                <td className="px-3 py-2 align-middle text-center @min-[660px]:@max-[1000px]:px-1">
                  <span className="text-xs font-semibold">
                    {stundenText(emp.summe.stunden)}
                  </span>
                  {emp.summe.ausfall > 0 && <span className="block text-[10px] whitespace-nowrap text-muted-foreground @min-[660px]:@max-[1000px]:whitespace-normal">{stundenText(emp.summe.ausfall)} fallen aus</span>}
                </td>
              </tr>
            ))}
            {/* Offene Plaetze haben keine Person und bekaemen sonst in dieser Ansicht keine Zeile. */}
            {unbesetzt.length > 0 && (
              <tr className="border-t">
                <th scope="row" className={cn("border-r px-3 py-2 text-left align-middle text-xs @min-[660px]:@max-[1000px]:px-2", UNBESETZT_TEXT)}>Unbesetzt</th>
                {weekDates.map((date, idx) => (
                  <td key={idx} className={cn("min-w-[100px] border-r px-2 py-1.5 text-center align-middle @min-[660px]:min-w-0 @min-[660px]:@max-[1000px]:px-0.5 print:min-w-0", date === todayDate && "bg-primary/[0.03]")}>
                    <div className="space-y-1">
                      {unbesetzt.filter((s) => s.dayOfWeek === idx + 1).map((s) => (
                        <div key={s.id} title={[s.branch?.name, s.title].filter(Boolean).join(" · ")} className={cn("mx-auto w-fit rounded border px-1.5 py-0.5 text-[11px] whitespace-nowrap @min-[660px]:@max-[790px]:px-1", UNBESETZT_RAHMEN)}>
                          <span className="tabular">{s.shiftFrom}–{s.shiftTo}</span>{s.kind === "NIGHT_DUTY" && <span className="block">Notdienst</span>}
                          <span className={cn("block", UNBESETZT_TEXT)}>{plaetzeFehlen(s.missing ?? 0)}</span>
                          {!standort && s.branch && <span className="block max-w-[110px] truncate @min-[660px]:@max-[790px]:max-w-[62px] text-[10px] text-muted-foreground">{s.branch.name}</span>}
                        </div>
                      ))}
                    </div>
                  </td>
                ))}
                <td />
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
