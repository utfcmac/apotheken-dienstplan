"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { json } from "@/components/workforce/client";
import { isPlanner } from "@/components/layout/nav-config";
import { berlinDate } from "@/lib/berlin";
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
import { ViewSwitcher } from "./view-switcher";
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
    return branch ? branch.name + (branch.isActive ? "" : " (inaktiv)") : "";
  }
  if (ansicht === "flexible" || ansicht === "month") return "Standort wählen";
  if (!me) return "";
  return isPlanner(me.role) ? "Alle Standorte" : "Mein Dienstplan";
}

const PFEIL = "flex h-full w-9 items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";

/**
 * Kopf aller Dienstplan-Ansichten. Pfeile, "Heute", Zeitraum und Umschalter
 * stehen immer an derselben Stelle; die Reihenfolge ist so gewaehlt, dass
 * wechselnde Textlaengen keinen Knopf verschieben. Die Hoehe steht als
 * --plan-kopf-hoehe in globals.css.
 */
export function PlanKopf() {
  const router = useRouter();
  const [, , ansichtText, zeitraumText] = usePathname().split("/");
  const suche = useSearchParams();
  const standort = suche.get("standort");
  const ansicht = (ansichtText || "flexible") as Ansicht;
  const name = useStandortName(standort, ansicht);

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
    <header data-plan-kopf className="sticky top-[var(--kopf-hoehe)] z-20 -mx-4 -mt-5 h-[var(--plan-kopf-hoehe)] border-b bg-background px-4 md:-mx-6 md:px-6 lg:-mx-8 lg:px-8">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2 lg:flex-nowrap">
        <div className="flex h-10 min-w-0 flex-1 items-center gap-2 sm:gap-3">
          <div className="flex h-9 shrink-0 items-center overflow-hidden rounded-[var(--radius)] border bg-card">
            <Link href={versetzt(-1)} aria-label={imMonat ? "Vorheriger Monat" : "Vorherige Woche"} className={PFEIL}>
              <ChevronLeft className="size-4" />
            </Link>
            <span className="h-full w-px bg-border" aria-hidden="true" />
            <Link href={versetzt(1)} aria-label={imMonat ? "Nächster Monat" : "Nächste Woche"} className={PFEIL}>
              <ChevronRight className="size-4" />
            </Link>
          </div>
          <Link
            href={heutePfad}
            className="flex h-9 shrink-0 items-center rounded-[var(--radius)] border bg-card px-3 text-[13px] font-medium transition-colors hover:bg-muted"
            onClick={(e) => {
              if (!istHeute || e.metaKey || e.ctrlKey || e.shiftKey) return;
              // Der Zeitraum stimmt schon: nur den heutigen Tag ins Bild holen.
              e.preventDefault();
              if (gemerkt) router.replace(planPfad(ansicht, monatText(monat), { standort }), { scroll: false });
              if (!zeigeTag(heute)) window.scrollTo({ top: 0 });
            }}
          >
            Heute
          </Link>
          <div className="min-w-0">
            <p className="app-label truncate">{name || "\u00a0"}</p>
            <ZeitraumWahl woche={imMonat ? null : woche} monat={monat} heute={heute} zuWoche={zuWoche} zuMonat={zuMonat} />
          </div>
        </div>
        <ViewSwitcher
          aktiv={ansicht === "classic" ? "flexible" : ansicht}
          pfade={{
            flexible: planPfad("flexible", wocheText(woche), { standort }),
            employee: planPfad("employee", wocheText(woche), { standort }),
            month: planPfad("month", monatText(monat), { standort, woche: imMonat ? gemerkt : woche }),
          }}
        />
      </div>
    </header>
  );
}
