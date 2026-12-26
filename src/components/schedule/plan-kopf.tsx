"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, LayoutGrid, User } from "lucide-react";
import { json } from "@/components/workforce/client";
import { isPlanner } from "@/components/layout/nav-config";
import { AnsichtSchalter, ZeitraumKopf } from "@/components/layout/zeitraum-kopf";
import { berlinDate } from "@/lib/berlin";
import { summaryCan } from "@/lib/access-shared";
import { useCurrentMember } from "@/lib/hooks/use-current-member";
import {
  gleicheWoche,
  gleicherMonat,
  leseMonat,
  leseWoche,
  monatAm,
  monatText,
  monatVersetzt,
  monatZurWoche,
  planPfad,
  wocheAm,
  wocheText,
  wocheVersetzt,
  wocheZumMonat,
  type Ansicht,
} from "@/lib/plan-zeitraum";
import { zeigeTag } from "./plan-rahmen";
import { ZeitraumWahl } from "./zeitraum-wahl";

/** Name ueber dem Zeitraum: Standort oder die zusammengefuehrte Sicht. */
function useStandortName(standort: string | null, ansicht: Ansicht): string {
  const { data: me } = useCurrentMember();
  const { data } = useQuery({
    queryKey: ["branches", "VIEW_SCHEDULE"],
    queryFn: () => json<{ branches: { id: string; name: string; isActive: boolean }[] }>("/api/branches?right=VIEW_SCHEDULE"),
  });
  if (standort === "ohne") return "Altbestand";
  if (standort) {
    const branch = data?.branches.find((b) => b.id === standort);
    if (branch) return branch.name + (branch.isActive ? "" : " (inaktiv)");
    return data && me && !isPlanner(me.role) ? "Mein Dienstplan" : "";
  }
  if (ansicht === "flexible" || ansicht === "month") return "Standort wählen";
  if (!me) return "";
  return isPlanner(me.role) ? "Alle Standorte" : "Mein Dienstplan";
}

const ANSICHTEN = [
  { key: "flexible", label: "Planung", icon: LayoutGrid },
  { key: "employee", label: "Mitarbeiter", icon: User },
  { key: "month", label: "Monat", icon: CalendarDays },
] as const;

/** Kopf aller Dienstplan-Ansichten. */
export function PlanKopf() {
  const router = useRouter();
  const [, , ansichtText, zeitraumText] = usePathname().split("/");
  const suche = useSearchParams();
  const standort = suche.get("standort");
  const ansicht = (ansichtText || "flexible") as Ansicht;
  const name = useStandortName(standort, ansicht);
  const { data: me } = useCurrentMember();

  const heute = berlinDate();
  const imMonat = ansicht === "month";
  const gemerkt = leseWoche(suche.get("woche"));
  const monatDerAdresse = imMonat ? leseMonat(zeitraumText) : null;
  const woche = imMonat ? wocheZumMonat(monatDerAdresse ?? monatAm(heute), gemerkt, heute) : (leseWoche(zeitraumText) ?? wocheAm(heute));
  const monat = imMonat ? (monatDerAdresse ?? monatAm(heute)) : monatZurWoche(woche, heute);

  const zuWoche = (w: typeof woche) => planPfad(imMonat ? "flexible" : ansicht, wocheText(w), { standort });
  const zuMonat = (m: typeof monat) => planPfad("month", monatText(m), { standort, woche: gemerkt });
  const versetzt = (um: number) => (imMonat ? zuMonat(monatVersetzt(monat, um)) : zuWoche(wocheVersetzt(woche, um)));

  const istHeute = imMonat ? gleicherMonat(monat, monatAm(heute)) : gleicheWoche(woche, wocheAm(heute));
  const tag = ansicht === "flexible" || imMonat ? heute : undefined;
  const heutePfad = planPfad(ansicht, imMonat ? monatText(monatAm(heute)) : wocheText(wocheAm(heute)), { standort, tag });

  return (
    <ZeitraumKopf
      zurueck={{ href: versetzt(-1), label: imMonat ? "Vorheriger Monat" : "Vorherige Woche" }}
      weiter={{ href: versetzt(1), label: imMonat ? "Nächster Monat" : "Nächste Woche" }}
      heute={{
        href: heutePfad,
        onClick: (e) => {
          if (!istHeute || e.metaKey || e.ctrlKey || e.shiftKey) return;
          // Der Zeitraum stimmt schon: nur den heutigen Tag ins Bild holen.
          e.preventDefault();
          if (gemerkt) router.replace(planPfad(ansicht, monatText(monat), { standort }), { scroll: false });
          if (!zeigeTag(heute)) window.scrollTo({ top: 0 });
        },
      }}
      name={name}
      umschalter={
        // Ohne Einsicht in einen Standortplan gibt es nur die eigene Woche.
        (!me || summaryCan(me.access, "VIEW_SCHEDULE")) && <AnsichtSchalter
          ansichten={ANSICHTEN}
          aktiv={ansicht === "classic" ? "flexible" : ansicht}
          pfade={{
            flexible: planPfad("flexible", wocheText(woche), { standort }),
            employee: planPfad("employee", wocheText(woche), { standort }),
            month: planPfad("month", monatText(monat), { standort, woche: imMonat ? gemerkt : woche }),
          }}
        />
      }
    >
      <ZeitraumWahl woche={imMonat ? null : woche} monat={monat} heute={heute} zuWoche={zuWoche} zuMonat={zuMonat} />
    </ZeitraumKopf>
  );
}
