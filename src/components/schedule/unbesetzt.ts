/**
 * Unbesetzte Plaetze sehen in jeder Ansicht gleich aus: rote Zahl, roter
 * Hinweis, roter Rahmen. Ocker bleibt Hinweisen vorbehalten, bei denen niemand
 * fehlt; ein Entwurf ist am gestrichelten Rahmen zu erkennen.
 */
export const UNBESETZT_RAHMEN = "border-destructive/50 bg-[color-mix(in_oklab,var(--destructive)_4%,var(--card))]";
export const UNBESETZT_TEXT = "font-medium text-destructive";
export const plaetzeFehlen = (n: number) => (n === 1 ? "1 Platz fehlt" : `${n} Plätze fehlen`);
