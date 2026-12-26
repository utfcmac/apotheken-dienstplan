"use client";

/**
 * Haelt offene Seiten aktuell. Der Server meldet nur "hier hat sich etwas
 * geaendert"; daraufhin laedt nach, was gerade zu sehen ist. Einzelne Daten je
 * Ereignis auszuwaehlen hat sich nicht bewaehrt: Eine Entscheidung aendert
 * Plan, Startseite, Zaehler und Konten zugleich.
 *
 * Ohne Verbindung wird alle 15 Sekunden nachgefragt.
 */

import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSocket, useSocketStatus } from "@/lib/socket";

const EREIGNISSE = ["schedule:updated", "booking:changed", "message:new", "data:changed"];
/** Mehrere Meldungen kurz hintereinander loesen nur ein Nachladen aus. */
const SAMMELN_MS = 200;

export function SocketProvider({ children }: { children: React.ReactNode }) {
  const { subscribe } = useSocket();
  const verbunden = useSocketStatus() === "connected";
  const queryClient = useQueryClient();
  const schonVerbunden = useRef(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const nachladen = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void queryClient.invalidateQueries(), SAMMELN_MS);
    };
    const ende = EREIGNISSE.map((ereignis) => subscribe(ereignis, nachladen));
    return () => {
      clearTimeout(timer);
      ende.forEach((abmelden) => abmelden());
    };
  }, [subscribe, queryClient]);

  useEffect(() => {
    const { queries } = queryClient.getDefaultOptions();
    queryClient.setDefaultOptions({ queries: { ...queries, refetchInterval: verbunden ? false : 15_000 } });
    // Was waehrend einer Unterbrechung geschah, hat niemand gemeldet.
    if (verbunden && schonVerbunden.current) void queryClient.invalidateQueries();
    schonVerbunden.current ||= verbunden;
  }, [verbunden, queryClient]);

  return <>{children}</>;
}
