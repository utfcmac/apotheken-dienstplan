"use client";

import { planPfad, wocheText } from "@/lib/plan-zeitraum";
import { BranchPicker } from "./branch-picker";
import { ScheduleGrid } from "./schedule-grid";

interface ScheduleGridWrapperProps {
  weekNumber: number;
  year: number;
  /** Standort des Wochenplans; ohne Standort wird zuerst einer gewaehlt. */
  standort: string | null;
}

/** Wochenplan eines Standorts; ohne Standort zuerst die Auswahl. */
export function ScheduleGridWrapper({ weekNumber, year, standort }: ScheduleGridWrapperProps) {
  if (!standort) {
    return <BranchPicker title="Wochenplan" href={(id) => planPfad("flexible", wocheText({ weekNumber, year }), { standort: id })} />;
  }
  return <ScheduleGrid weekNumber={weekNumber} year={year} standort={standort} />;
}
