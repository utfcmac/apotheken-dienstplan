"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { istEintrag } from "@/lib/sprungziele";

const abonniere = (melde: () => void) => { window.addEventListener("hashchange", melde); return () => window.removeEventListener("hashchange", melde); };

/** Marke aus der Adresse (#antrag-…). Gekuerzte Listen zeigen damit den gesuchten Eintrag trotzdem. */
export const useSprungmarke = () => useSyncExternalStore(abonniere, () => window.location.hash.slice(1), () => "");

const TAKT = 100;
/** So lange wird nachgefuehrt, wenn darueber noch Inhalte nachladen. */
const NACHFUEHREN = 1500;
/** Erst danach gilt ein Eintrag als nicht mehr vorhanden. */
const GEDULD = 2000;

/** Bewegt nur, was noetig ist: Ist der Eintrag schon gut zu sehen, bleibt die Umgebung stehen. Zu Grosses beginnt am Anfang. */
function zeige(el: HTMLElement) {
  const { top, bottom } = el.getBoundingClientRect(), { innerHeight: hoehe, innerWidth: breite } = window;
  el.scrollIntoView({
    block: top > hoehe * 0.2 && bottom < hoehe * 0.85 ? "nearest" : el.offsetHeight > hoehe * 0.6 ? "start" : "center",
    inline: el.offsetWidth > breite * 0.5 ? "start" : "center",
  });
}

/**
 * Holt den verlinkten Eintrag (data-ziel) ins Bild und umrahmt ihn bis zum
 * naechsten Klick. Die Inhalte laden nach und nach, deshalb wird gewartet;
 * sobald jemand selbst scrollt, bewegt sich nichts mehr von allein.
 */
export function Sprungmarke() {
  const aktuell = useSprungmarke(), seite = usePathname(), client = useQueryClient();
  useEffect(() => {
    // Beim Seitenwechsel steht die neue Adresse erst jetzt fest.
    const marke = window.location.hash.slice(1);
    if (!marke) return;
    const auswahl = `[data-ziel~="${CSS.escape(marke)}"]`, beginn = Date.now();
    let gefunden = 0, selbst = false, umrahmt: HTMLElement | null = null;
    const markiere = (el: HTMLElement | null) => {
      umrahmt?.removeAttribute("data-markiert");
      el?.setAttribute("data-markiert", "");
      umrahmt = el;
    };
    const takt = setInterval(() => {
      const el = [...document.querySelectorAll<HTMLElement>(auswahl)].find((x) => x.offsetParent);
      if (!el) {
        if (Date.now() - beginn < GEDULD || client.isFetching()) return;
        clearInterval(takt);
        if (istEintrag(marke)) toast.info("Den verlinkten Eintrag gibt es hier nicht mehr.", { description: "Er ist vermutlich schon erledigt oder wurde geändert." });
        return;
      }
      gefunden ||= Date.now();
      if (el !== umrahmt) markiere(el);
      if (!selbst) zeige(el);
      if (Date.now() - gefunden > NACHFUEHREN) clearInterval(takt);
    }, TAKT);
    const uebernimmt = () => { selbst = true; }, loese = () => { if (umrahmt) { clearInterval(takt); markiere(null); } };
    const gesten = ["wheel", "touchstart", "keydown"] as const;
    for (const g of gesten) window.addEventListener(g, uebernimmt, { passive: true });
    window.addEventListener("click", loese);
    return () => {
      clearInterval(takt);
      markiere(null);
      for (const g of gesten) window.removeEventListener(g, uebernimmt);
      window.removeEventListener("click", loese);
    };
  }, [aktuell, seite, client]);
  return null;
}
