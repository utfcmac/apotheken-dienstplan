import { getISOWeek, getISOWeekYear } from "date-fns";
import { berlinDate } from "@/lib/berlin";

/**
 * Get the current ISO calendar week and year.
 */
export function getCurrentKW(): { weekNumber: number; year: number } {
  const now = new Date(berlinDate() + "T12:00:00");
  return { weekNumber: getISOWeek(now), year: getISOWeekYear(now) };
}

/**
 * Format a week number + year as "09-2026".
 */
export function formatKW(weekNumber: number, year: number): string {
  return `${String(weekNumber).padStart(2, "0")}-${year}`;
}

/** "2026-02-24" als "24.02." - ohne Umweg ueber Date, das je nach Zeitzone des Geraets einen Tag daneben laege. */
export function formatDateShort(date: string): string {
  return `${date.slice(8, 10)}.${date.slice(5, 7)}.`;
}

/** German day abbreviations (Mon-Sun in ISO order). */
export const dayNames = [
  "Mo",
  "Di",
  "Mi",
  "Do",
  "Fr",
  "Sa",
  "So",
] as const;

/** English day abbreviations (Mon-Sun in ISO order). */
export const dayNamesEn = [
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
  "Sun",
] as const;

/** German month abbreviations (index 0 = January). */
export const monthNames = [
  "Jan",
  "Feb",
  "Mär",
  "Apr",
  "Mai",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Okt",
  "Nov",
  "Dez",
] as const;

/** Deutsche Monatsnamen, ausgeschrieben (Index 0 = Januar). */
export const monthNamesLong = [
  "Januar",
  "Februar",
  "März",
  "April",
  "Mai",
  "Juni",
  "Juli",
  "August",
  "September",
  "Oktober",
  "November",
  "Dezember",
] as const;

/** English month abbreviations (index 0 = January). */
export const monthNamesEn = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;
