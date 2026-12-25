import { berlinDate } from "@/lib/berlin";
import { cn } from "@/lib/utils";
import type { ShiftData } from "@/types/schedule";
import type { MonthPlan } from "./month-grid";

const cell = "border border-neutral-400 px-0 py-[1mm] text-center align-middle";
const german = (date: string) => date.split("-").reverse().join(".");
const monthName = (first: string) => new Date(first + "T12:00:00Z").toLocaleDateString("de-DE", { month: "long", year: "numeric" });

/** Beginn ueber Ende: so passt ein Monat auf A4 quer. */
function Times({ shift, continued = false, count = 1 }: { shift: ShiftData; continued?: boolean; count?: number }) {
  return (
    <div className="leading-[1.15] not-first:mt-[0.7mm] not-first:border-t not-first:border-dotted not-first:border-neutral-400 not-first:pt-[0.7mm]">
      {continued ? "bis" : shift.shiftFrom}<br />{shift.shiftTo}{shift.endsNextDay && !continued && "*"}
      {shift.kind === "NIGHT_DUTY" && <div className="font-bold">ND</div>}
      {count > 1 && <div className="font-bold">{count}×</div>}
    </div>
  );
}

/**
 * Monatsplan zum Aushaengen, nur im Druck sichtbar: eine Zeile je Person.
 * Der Aushang ist fuer alle lesbar. Deshalb stehen Entwuerfe nicht darauf, und
 * wer ausfaellt, fehlt ohne Hinweis - der Platz erscheint unter "Noch offen".
 */
export function MonthPrint({ plan }: { plan: MonthPlan }) {
  const people = new Map<string, { name: string; sort: string; days: Map<string, { shift: ShiftData; continued: boolean }[]> }>();
  const open = new Map<string, ShiftData[]>();
  for (const day of plan.days) {
    const entries = [...day.continuations.map((shift) => ({ shift, continued: true })), ...day.shifts.map((shift) => ({ shift, continued: false }))];
    for (const entry of entries.filter((e) => e.shift.isPublic)) {
      for (const { user, unavailable } of entry.shift.bookings) {
        if (unavailable) continue;
        if (!people.has(user.id)) people.set(user.id, { name: user.firstName + " " + user.lastName, sort: user.lastName + " " + user.firstName, days: new Map() });
        const { days } = people.get(user.id)!;
        days.set(day.date, [...(days.get(day.date) ?? []), entry]);
      }
      if (!entry.continued && (entry.shift.missing ?? 0) > 0) open.set(day.date, [...(open.get(day.date) ?? []), entry.shift]);
    }
  }
  const rows = [...people.entries()].sort(([, a], [, b]) => a.sort.localeCompare(b.sort, "de"));
  const shown = plan.days.flatMap((d) => [...d.continuations, ...d.shifts]).filter((s) => s.isPublic);
  const drafts = plan.weeks.filter((w) => w.isPublic === false && w.shifts > 0).map((w) => w.weekNumber);
  const notes = [
    shown.some((s) => s.kind === "NIGHT_DUTY") && "ND = Notdienst",
    shown.some((s) => s.endsNextDay) && "* endet am Folgetag",
    drafts.length > 0 && `KW ${drafts.join(", ")}: noch nicht veröffentlicht`,
  ].filter(Boolean);
  const weekend = (weekday: number) => weekday > 5 && "bg-neutral-200 [print-color-adjust:exact]";

  return (
    <section className="hidden bg-white text-black print:block" data-aushang>
      <div className="mb-[3mm] flex items-baseline justify-between gap-4">
        <h1 className="text-[15pt] font-semibold">Dienstplan {monthName(plan.first)} · {plan.branch.name}</h1>
        <p className="text-[8pt]">Stand {german(berlinDate())}</p>
      </div>
      <table className="tabular w-full table-fixed border-collapse text-[6.8pt]">
        <thead>
          <tr>
            <th className={cn(cell, "w-[32mm] px-[1.5mm] text-left text-[8pt]")}>Name</th>
            {plan.days.map((d) => (
              <th key={d.date} className={cn(cell, "font-semibold", weekend(d.weekday))}>
                {["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"][d.weekday - 1]}<br />{Number(d.date.slice(8))}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([id, person]) => (
            <tr key={id}>
              <th className={cn(cell, "px-[1.5mm] text-left text-[8pt] font-medium break-words")}>{person.name}</th>
              {plan.days.map((d) => <td key={d.date} className={cn(cell, weekend(d.weekday))}>{person.days.get(d.date)?.map(({ shift, continued }) => <Times key={shift.id} shift={shift} continued={continued} />)}</td>)}
            </tr>
          ))}
          {open.size > 0 && (
            <tr>
              <th className={cn(cell, "px-[1.5mm] text-left text-[8pt] font-bold")}>Noch offen</th>
              {plan.days.map((d) => <td key={d.date} className={cn(cell, weekend(d.weekday))}>{open.get(d.date)?.map((s) => <Times key={s.id} shift={s} count={s.missing} />)}</td>)}
            </tr>
          )}
        </tbody>
      </table>
      {notes.length > 0 && <p className="mt-[2mm] text-[8pt]">{notes.join(" · ")}</p>}
    </section>
  );
}
