import { z } from "zod";

/** Prüffehler ohne eigenen Text auf Deutsch, z. B. für ein leeres Pflichtfeld. */
z.config({
  customError: (issue) => {
    if (issue.code === "too_small" && issue.origin === "string") return Number(issue.minimum) > 1 ? `Bitte mindestens ${issue.minimum} Zeichen eingeben.` : "Bitte alle Pflichtfelder ausfüllen.";
    if (issue.code === "too_big" && issue.origin === "string") return `Der Text darf höchstens ${issue.maximum} Zeichen lang sein.`;
    if (issue.code === "too_small" && issue.origin === "array") return "Bitte mindestens einen Eintrag wählen.";
    if (issue.code === "too_small") return `Der Wert muss mindestens ${issue.minimum} sein.`;
    if (issue.code === "too_big") return `Der Wert darf höchstens ${issue.maximum} sein.`;
    if (issue.code === "invalid_format" && issue.format === "email") return "Bitte eine gültige E-Mail-Adresse eingeben.";
    return "Bitte die Eingaben prüfen.";
  },
});

/** Alle Prüffehler einer Eingabe als ein Text, jede Meldung nur einmal. */
export const validationText = (error: z.ZodError) => [...new Set(error.issues.map((issue) => issue.message))].join(" ");
