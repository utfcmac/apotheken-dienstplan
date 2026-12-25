import { creditedMinutes } from "./berlin";
import type { ShiftData } from "@/types/schedule";

export type PlanStunden = { stunden: number; ausfall: number };

/**
 * Geplante Stunden je Person. Schichten, in denen sie ausfaellt, stehen
 * getrennt: auch das Stundenkonto (balance.ts) schreibt sie nicht gut. Ein
 * Nachtdienst, der vor der Abwesenheit beginnt, zaehlt dagegen (hoursCount).
 */
export function planStunden(shifts: Pick<ShiftData, "shiftFrom" | "shiftTo" | "pauseOption" | "pauseValue" | "creditMinutes" | "bookings">[]): Map<string, PlanStunden> {
  const summen = new Map<string, PlanStunden>();
  for (const shift of shifts) {
    const dauer = creditedMinutes(shift) / 60;
    for (const { userId, unavailable, hoursCount } of shift.bookings) {
      const summe = summen.get(userId) ?? { stunden: 0, ausfall: 0 };
      summe[unavailable && !hoursCount ? "ausfall" : "stunden"] += dauer;
      summen.set(userId, summe);
    }
  }
  return summen;
}
