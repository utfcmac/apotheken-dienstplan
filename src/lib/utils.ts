import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Stunden in deutscher Schreibweise, z. B. "42,5 h". */
export function stundenText(hours: number) {
  return hours.toLocaleString("de-DE", { maximumFractionDigits: 2 }) + " h"
}
