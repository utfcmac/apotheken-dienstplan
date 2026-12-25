import { redirect } from "next/navigation";
import { ScheduleGridWrapper } from "@/components/schedule/schedule-grid-wrapper";
import { berlinDate } from "@/lib/berlin";
import { leseWoche, planPfad, wocheAm, wocheText } from "@/lib/plan-zeitraum";

interface ScheduleKWPageProps {
  params: Promise<{ kw: string }>;
  searchParams: Promise<{ standort?: string }>;
}

/** Wochenplan eines Standorts (?standort=ID); ohne Standort die Auswahl. */
export default async function ScheduleKWPage({ params, searchParams }: ScheduleKWPageProps) {
  const { kw } = await params;
  const { standort } = await searchParams;
  const woche = leseWoche(kw);
  if (!woche) redirect(planPfad("flexible", wocheText(wocheAm(berlinDate())), { standort }));

  const { weekNumber, year } = woche;

  return <ScheduleGridWrapper weekNumber={weekNumber} year={year} standort={standort ?? null} />;
}
