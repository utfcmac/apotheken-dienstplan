import {
  startOfISOWeek,
  addDays,
  getISOWeek,
  getISOWeekYear,
  format,
} from "date-fns";
import { berlinDate } from "@/lib/berlin";

/**
 * Get the current ISO calendar week and year.
 */
export function getCurrentKW(): { weekNumber: number; year: number } {
  const now = new Date(berlinDate() + "T12:00:00");
  return { weekNumber: getISOWeek(now), year: getISOWeekYear(now) };
}

/**
 * Get all 7 dates (Mon-Sun) of a given ISO week.
 */
export function getWeekDates(weekNumber: number, year: number): Date[] {
  // Jan 4 is always in ISO week 1
  const jan4 = new Date(year, 0, 4);
  const startOfWeek1 = startOfISOWeek(jan4);
  const targetDate = addDays(startOfWeek1, (weekNumber - 1) * 7);
  const weekStart = startOfISOWeek(targetDate);

  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

/**
 * Format a week number + year as "09-2026".
 */
export function formatKW(weekNumber: number, year: number): string {
  return `${String(weekNumber).padStart(2, "0")}-${year}`;
}

/**
 * Format a date as "dd.MM" (e.g. "24.02").
 */
export function formatDateShort(date: Date): string {
  return format(date, "dd.MM.");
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
