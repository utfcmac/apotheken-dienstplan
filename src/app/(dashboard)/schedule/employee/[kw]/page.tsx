import { redirect } from "next/navigation";
import { EmployeeGridWrapper } from "@/components/schedule/employee-grid-wrapper";
import { berlinDate } from "@/lib/berlin";
import { leseWoche, planPfad, wocheAm, wocheText } from "@/lib/plan-zeitraum";
import { getWeekDates } from "@/lib/utils/calendar";

interface EmployeeKWPageProps {
  params: Promise<{ kw: string }>;
  searchParams: Promise<{ standort?: string }>;
}

/** Mit Standort: nur dieser Plan; ohne: eigene Schichten und freigegebene Plaene. */
export default async function EmployeeKWPage({ params, searchParams }: EmployeeKWPageProps) {
  const { kw } = await params;
  const { standort } = await searchParams;
  const woche = leseWoche(kw);
  if (!woche) redirect(planPfad("employee", wocheText(wocheAm(berlinDate())), { standort }));

  const { weekNumber, year } = woche;
  const weekDateStrings = getWeekDates(weekNumber, year).map((d) => d.toISOString());

  return (
    <>
      <h1 className="hidden text-[18px] print:block">Dienstplan KW {weekNumber}/{year}</h1>
      <EmployeeGridWrapper weekNumber={weekNumber} year={year} weekDateStrings={weekDateStrings} standort={standort ?? null} />
    </>
  );
}
