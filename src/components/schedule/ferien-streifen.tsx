import { ferienAm, type FerienAnzeige } from "@/lib/schulferien";

const kurz = (d: string) => d.slice(8) + "." + d.slice(5, 7) + ".";

/** Monatsplan: je Land ein schmaler Streifen ueber den Tagen einer Woche. Wochen ohne Ferien bekommen keine Zeile. */
export function FerienWoche({ anzeige, tage }: { anzeige: FerienAnzeige; tage: (string | null)[] }) {
  const zeilen = anzeige.laender.flatMap((land) => {
    const stuecke = anzeige.ferien.filter((f) => f.region === land.code).flatMap((f) => {
      const treffer = tage.flatMap((d, i) => (d && f.from <= d && f.to >= d ? [i] : []));
      return treffer.length ? [{ f, von: treffer[0], bis: treffer[treffer.length - 1] }] : [];
    });
    return stuecke.length ? [{ land, stuecke }] : [];
  });
  if (!zeilen.length) return null;
  return (
    <div className="grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] gap-y-0.5 border-b border-[var(--linie-fein)] py-1">
      {zeilen.map(({ land, stuecke }, zeile) => stuecke.map(({ f, von, bis }) => {
        const text = `Schulferien ${land.name}: ${f.name}, ${kurz(f.from)}–${kurz(f.to)}`;
        return (
          <div key={f.id} data-ferien={land.kurz} role="img" aria-label={text} title={text} style={{ gridRow: zeile + 1, gridColumn: `${von + 2} / ${bis + 3}` }}
            className="mx-1 h-3.5 min-w-0 truncate rounded-[3px] bg-foreground/10 px-1.5 text-[10px] leading-[14px] text-muted-foreground">
            <span className="font-semibold text-foreground">{land.kurz}</span> {f.name}
          </div>
        );
      }))}
    </div>
  );
}

/** Tagesliste auf dem Handy: dieselbe Angabe als Text. */
export function FerienHinweis({ anzeige, date }: { anzeige: FerienAnzeige; date: string }) {
  const laender = ferienAm(anzeige, date).filter((l) => l !== "Ferien");
  if (!laender.length && !anzeige.ferien.some((f) => f.from <= date && f.to >= date)) return null;
  return <span className="mr-auto text-[11px] text-muted-foreground">Ferien{laender.length > 0 && " " + laender.join(", ")}</span>;
}
