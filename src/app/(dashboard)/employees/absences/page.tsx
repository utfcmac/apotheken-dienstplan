"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CalendarDays, CalendarRange, Columns3, List, Plus } from "lucide-react";
import { AbsenceCalendar } from "@/components/employees/absence-calendar";
import { AbsenceForm } from "@/components/employees/absence-form";
import { AbsenceList } from "@/components/employees/absence-list";
import { useAbsences } from "@/components/employees/use-absences";
import { AnsichtSchalter, ZeitraumKopf } from "@/components/layout/zeitraum-kopf";
import { PlanLeiste } from "@/components/schedule/plan-leiste";
import { zeigeTag } from "@/components/schedule/plan-rahmen";
import { ZeitraumWahl } from "@/components/schedule/zeitraum-wahl";
import { Button } from "@/components/ui/button";
import { OwnAccount } from "@/components/workforce/account";
import { Availability } from "@/components/workforce/availability";
import { abwesenheitsPfad, leseAnker, leseAnsicht, spanneVon, versetzt } from "@/lib/abwesenheit-zeitraum";
import { berlinDate } from "@/lib/berlin";
import { monatAm } from "@/lib/plan-zeitraum";

const ANSICHTEN = [
  { key: "liste", label: "Liste", icon: List },
  { key: "monat", label: "Monat", icon: CalendarDays },
  { key: "quartal", label: "Quartal", icon: Columns3 },
  { key: "jahr", label: "Jahr", icon: CalendarRange },
] as const;

const EINHEIT = { monat: ["Vorheriger Monat", "Nächster Monat"], quartal: ["Vorheriges Quartal", "Nächstes Quartal"], jahr: ["Vorjahr", "Folgejahr"] };

function Absences() {
  const suche = useSearchParams();
  const heute = berlinDate();
  const ansicht = leseAnsicht(suche.get("ansicht")), monat = leseAnker(suche.get("monat"), heute);
  const stufe = ansicht === "liste" ? null : ansicht;
  const [neu, setNeu] = useState<{ from: string; userId?: string } | null>(null);
  const [sprung, setSprung] = useState(0);
  const { data } = useAbsences();
  // Knopf und Formular heissen gleich, auch wenn im Formular die Person wechselt.
  const eintragen = (data?.people.length ?? 0) > 1 ? "Abwesenheit eintragen" : "Abwesenheit beantragen";

  const spanne = stufe && spanneVon(stufe, monat);
  const vorgabe = spanne && (heute < spanne.von || heute > spanne.bis) ? spanne.von : heute;

  return (
    <>
      <ZeitraumKopf
        zurueck={{ href: stufe && abwesenheitsPfad(stufe, versetzt(stufe, monat, -1)), label: stufe ? EINHEIT[stufe][0] : "" }}
        weiter={{ href: stufe && abwesenheitsPfad(stufe, versetzt(stufe, monat, 1)), label: stufe ? EINHEIT[stufe][1] : "" }}
        heute={{
          href: abwesenheitsPfad(ansicht, monatAm(heute)),
          onClick: (e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey) return;
            if (stufe) return setSprung((n) => n + 1);
            e.preventDefault();
            if (!zeigeTag(heute)) window.scrollTo({ top: 0 });
          },
        }}
        name="Abwesenheiten"
        umschalter={
          <AnsichtSchalter
            ansichten={ANSICHTEN}
            aktiv={ansicht}
            pfade={{ liste: abwesenheitsPfad("liste", monat), monat: abwesenheitsPfad("monat", monat), quartal: abwesenheitsPfad("quartal", monat), jahr: abwesenheitsPfad("jahr", monat) }}
          />
        }
      >
        {stufe ? (
          <ZeitraumWahl key={stufe} woche={null} monat={monat} stufe={stufe} heute={heute} zuMonat={(m) => abwesenheitsPfad(stufe, m)} />
        ) : (
          <h1 className="app-kennzahl -mb-1 truncate pb-1 text-[18px] leading-none sm:text-[20px]">Alle Einträge</h1>
        )}
      </ZeitraumKopf>

      <PlanLeiste className="flex-nowrap justify-between">
        <p className="text-[13px] text-muted-foreground">{!data ? "\u00a0" : data.canManage ? "Abwesenheiten eintragen und Anträge entscheiden" : "Urlaub und andere Abwesenheiten beantragen"}</p>
        <Button size="sm" className="shrink-0 gap-1.5" onClick={() => setNeu({ from: vorgabe })}>
          <Plus className="size-3.5" />
          {eintragen}
        </Button>
      </PlanLeiste>

      <div className="space-y-4">
        {stufe ? <AbsenceCalendar stufe={stufe} monat={monat} heute={heute} sprung={sprung} absences={data?.absences ?? []} onNeu={setNeu} /> : <AbsenceList />}
        <OwnAccount />
        <Availability />
      </div>
      <AbsenceForm open={!!neu} onOpenChange={(v) => !v && setNeu(null)} employees={data?.people} title={eintragen} defaultUserId={neu?.userId} defaultDateFrom={neu?.from} defaultDateTo={neu?.from} />
    </>
  );
}

export default function AbsencesPage() {
  return (
    <Suspense>
      <Absences />
    </Suspense>
  );
}
