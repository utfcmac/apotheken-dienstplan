"use client";

import { useSearchParams } from "next/navigation";
import { leseWoche, monatText, planPfad } from "@/lib/plan-zeitraum";
import { BranchPicker } from "./branch-picker";
import { MonthGrid } from "./month-grid";

interface MonthGridWrapperProps {
  month: number;
  year: number;
  standort: string | null;
}

export function MonthGridWrapper({ month, year, standort }: MonthGridWrapperProps) {
  const woche = leseWoche(useSearchParams().get("woche"));
  if (!standort) {
    return <BranchPicker title="Monatsdienstplan" href={(id) => planPfad("month", monatText({ month, year }), { standort: id, woche })} />;
  }
  return <MonthGrid month={month} year={year} standort={standort} />;
}
