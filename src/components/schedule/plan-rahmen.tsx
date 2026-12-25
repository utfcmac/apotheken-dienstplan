"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { PlanKopf } from "./plan-kopf";

type PlanFilter = {
  /** Hervorgehobene Person im Wochenplan */
  person: string | null;
  bereich: string | null;
  nurAnfragen: boolean;
  /** Monatsplan: nur Schichten mit offenen Plaetzen */
  nurOffen: boolean;
};

const LEER: PlanFilter = { person: null, bereich: null, nurAnfragen: false, nurOffen: false };

const FilterKontext = createContext<{ filter: PlanFilter; setzeFilter: (teil: Partial<PlanFilter>) => void } | null>(null);

/** Filter des Dienstplans; sie bleiben beim Blaettern und beim Wechsel der Ansicht erhalten. */
export function usePlanFilter() {
  const wert = useContext(FilterKontext);
  if (!wert) throw new Error("usePlanFilter braucht PlanRahmen");
  return wert;
}

/** Rahmen aller Dienstplan-Ansichten: ein Kopf und ein Filterstand für alle. */
export function PlanRahmen({ children }: { children: React.ReactNode }) {
  const suche = useSearchParams();
  const standort = suche.get("standort");
  // Der Filter gilt fuer einen Standort; bei einem anderen beginnt er leer.
  const [stand, setStand] = useState(() => ({ standort, filter: { ...LEER, nurOffen: suche.get("offen") === "1" } }));
  const filter = stand.standort === standort ? stand.filter : LEER;

  const setzeFilter = useCallback(
    (teil: Partial<PlanFilter>) => setStand((alt) => ({ standort, filter: { ...(alt.standort === standort ? alt.filter : LEER), ...teil } })),
    [standort]
  );

  // Eine andere Ansicht beginnt oben, nicht an der Stelle der vorigen.
  const ansicht = usePathname().split("/")[2], vorige = useRef(ansicht);
  useEffect(() => {
    if (vorige.current !== ansicht && !window.location.hash) window.scrollTo({ top: 0 });
    vorige.current = ansicht;
  }, [ansicht]);

  const wert = useMemo(() => ({ filter, setzeFilter }), [filter, setzeFilter]);

  return (
    <FilterKontext.Provider value={wert}>
      <PlanKopf />
      {children}
    </FilterKontext.Provider>
  );
}

/** Abstand, mit dem ein angesprungener Tag unter den stehenden Koepfen landet. */
export const TAG_ABSTAND = "scroll-mt-[calc(var(--kopf-hoehe)+var(--plan-kopf-hoehe)+8px)]";

/**
 * Bringt einen Tag (data-tag) ins Bild. In der Tagesliste auf dem Handy steht
 * er danach oben, im Monatsraster bewegt sich nur etwas, wenn er nicht zu sehen ist.
 */
export function zeigeTag(datum: string): boolean {
  const ziel = [...document.querySelectorAll<HTMLElement>(`[data-tag="${datum}"]`)].find((el) => el.offsetParent);
  ziel?.scrollIntoView({ block: window.matchMedia("(min-width: 768px)").matches ? "nearest" : "start" });
  return !!ziel;
}

/** Sprung zum Tag aus der Adresse (#tag-2026-12-25), sobald der Plan steht. */
export function useSprungZumTag(bereit: boolean) {
  useEffect(() => {
    const datum = window.location.hash.match(/^#tag-(\d{4}-\d{2}-\d{2})$/)?.[1];
    if (bereit && datum) zeigeTag(datum);
  }, [bereit]);
}
