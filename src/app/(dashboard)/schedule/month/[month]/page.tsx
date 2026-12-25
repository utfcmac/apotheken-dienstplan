import { redirect } from "next/navigation";
import { MonthGridWrapper } from "@/components/schedule/month-grid-wrapper";
import { berlinDate } from "@/lib/berlin";
import { leseMonat, monatAm, monatText, planPfad } from "@/lib/plan-zeitraum";

interface MonthPageProps {
  params: Promise<{ month: string }>;
  searchParams: Promise<{ standort?: string }>;
}

/** Monatsdienstplan eines Standorts; ohne Standort die Auswahl der freigegebenen Standorte. */
export default async function MonthViewPage({ params, searchParams }: MonthPageProps) {
  const { month } = await params;
  const { standort } = await searchParams;
  const monat = leseMonat(month);
  if (!monat) redirect(planPfad("month", monatText(monatAm(berlinDate())), { standort }));

  return <MonthGridWrapper month={monat.month} year={monat.year} standort={standort ?? null} />;
}
