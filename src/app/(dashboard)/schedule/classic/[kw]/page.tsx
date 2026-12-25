import { redirect } from "next/navigation";
import { ClassicGridWrapper } from "@/components/schedule/classic-grid-wrapper";
import { berlinDate } from "@/lib/berlin";
import { leseWoche, planPfad, wocheAm, wocheText } from "@/lib/plan-zeitraum";
import { getWeekDates } from "@/lib/utils/calendar";

interface ClassicKWPageProps {
  params: Promise<{ kw: string }>;
  searchParams: Promise<{ standort?: string }>;
}

/** Mit Standort: nur dieser Plan; ohne: eigene Schichten und freigegebene Plaene. */
export default async function ClassicKWPage({ params, searchParams }: ClassicKWPageProps) {
  const { kw } = await params;
  const { standort } = await searchParams;
  const woche = leseWoche(kw);
  if (!woche) redirect(planPfad("classic", wocheText(wocheAm(berlinDate())), { standort }));

  const { weekNumber, year } = woche;
  const weekDateStrings = getWeekDates(weekNumber, year).map((d) => d.toISOString());

  return (
    <ClassicGridWrapper weekNumber={weekNumber} year={year} weekDateStrings={weekDateStrings} standort={standort ?? null} />
  );
}
