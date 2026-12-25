/** Startwerte fuer neue Betriebe - alles laesst sich spaeter in der Oberflaeche aendern. */
export const DEFAULT_ABSENCE_CATEGORIES = [
  { name: "Urlaub", color: "#22c55e", isPaid: true, isVacation: true },
  { name: "Krank", color: "#ef4444", isPaid: true },
  { name: "Fortbildung", color: "#3b82f6", isPaid: true },
  { name: "Überstundenabbau", color: "#eab308", isPaid: true, usesBalance: true },
  { name: "Unbezahlt frei", color: "#6b7280", isPaid: false },
];

/** Uebliche Berufe in der Apotheke als Vorschlag bei Qualifikationen. */
export const PHARMACY_QUALIFICATIONS = ["Apotheker", "PTA", "PKA", "Pharmazieingenieur", "PhiP", "Auszubildende", "Bote"];

export const DEFAULT_OPENING_HOURS: Record<string, [string, string][]> = {
  "1": [["08:30", "18:30"]], "2": [["08:30", "18:30"]], "3": [["08:30", "18:30"]], "4": [["08:30", "18:30"]], "5": [["08:30", "18:30"]], "6": [["09:00", "13:00"]],
};
