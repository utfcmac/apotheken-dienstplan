"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";

/**
 * Anzahl ungelesener Nachrichten. Eine gemeinsame Abfrage fuer alle
 * Navigationsleisten, damit der Zaehler ueberall gleich steht.
 */
export function useUnreadCount(): number {
  const { data } = useQuery<{ count: number }>({
    queryKey: ["messages", "unread-count"],
    queryFn: () => fetch("/api/messages/unread-count").then((r) => r.json()),
    refetchInterval: 30000,
  });
  return data?.count ?? 0;
}

/** Nach Lesen, Verschieben oder Loeschen: Zaehler, Ordnerlisten und Startseite sofort neu laden. */
export function refreshMessageCounts(queryClient: QueryClient) {
  // Die offene Nachricht bleibt aussen vor: ihr Laden loest diese Aktualisierung selbst aus.
  queryClient.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] === "messages" && queryKey[1] !== "detail" });
  queryClient.invalidateQueries({ queryKey: ["dashboard"], exact: true });
}
