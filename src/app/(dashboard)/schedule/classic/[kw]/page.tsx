import { redirect } from "next/navigation";
import { ClassicGrid } from "@/components/schedule/classic-grid";
import { berlinDate } from "@/lib/berlin";
import { leseWoche, planPfad, wocheAm, wocheText } from "@/lib/plan-zeitraum";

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

  return (
    <ClassicGrid weekNumber={weekNumber} year={year} standort={standort ?? null} />
  );
}
