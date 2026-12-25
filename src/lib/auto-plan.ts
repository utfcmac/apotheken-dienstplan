/**
 * Automatische Besetzung offener Schichten.
 *
 * Ganzzahlige Optimierung mit HiGHS (MIT-Lizenz). Gerechnet wird in einem
 * eigenen Thread; es verlassen keine Daten den Server.
 *
 * Fest eingehalten: Verfuegbarkeit, Qualifikation, Arbeitstage, 11 Stunden
 * Ruhe, 10 Stunden je Tag, 48 Stunden je Woche und die erlaubte Mehrarbeit.
 * Danach zaehlt: Mindestbesetzung, offene Plaetze, Vertragszeit, faire Samstage.
 */
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { MAX_DAY_MINUTES, MAX_WEEK_MINUTES, REST_MINUTES, satisfies, segments, type CheckShift, type Need } from "./checks";
import { creditedMinutes, netMinutes, weekdayOf } from "./berlin";

export type PlanPerson = { userId: string; qualifications: string[]; workDays: number[]; weeklyMinutes: number; targetMinutes: number; recentSaturdays: number };
export type PlanInput = {
  /** Schichten der Woche mit bestehender Besetzung (userIds) und freien Plaetzen. */
  open: (CheckShift & { free: number })[];
  /** Alle Schichten der Personen in dieser und den Nachbarwochen. */
  existing: CheckShift[];
  people: PlanPerson[];
  needs: Need[];
  /** Erlaubte Zuordnungen nach den harten Pruefungen aus planning.ts */
  possible: (shiftId: string, userId: string) => boolean;
  overtimeMinutes: number;
  weekDates: string[];
};
export type Proposal = { shiftId: string; userId: string };

const W = { need: 5000, slot: 1000, over: 8, under: 2, saturday: 40 };

const SECONDS = 10;

/** Loest das Modell in einem eigenen Thread; nach Ablauf wird er hart beendet. */
function solve(model: string): Promise<{ status: string; values: Record<string, number> }> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(join(/* turbopackIgnore: true */ process.cwd(), "workers", "highs.mjs"), { workerData: { model, seconds: SECONDS } });
    const timer = setTimeout(() => { void worker.terminate(); reject(new Error("Automatische Planung: Zeit ueberschritten")); }, (SECONDS + 10) * 1000);
    const done = () => { clearTimeout(timer); void worker.terminate(); };
    worker.once("message", (result) => { done(); resolve(result); });
    worker.once("error", (error) => { done(); reject(error); });
    worker.once("exit", (code) => { if (code) reject(new Error("Automatische Planung wurde unerwartet beendet")); });
  });
}

/** Zwei Dienste derselben Person, die nicht zusammenpassen. */
export function clash(a: CheckShift, b: CheckShift): boolean {
  if (a.start < b.end && b.start < a.end) return true;
  if (a.date === b.date) return false;
  const [first, second] = a.start < b.start ? [a, b] : [b, a];
  return second.start - first.end < REST_MINUTES;
}

export async function solvePlan(input: PlanInput): Promise<Proposal[]> {
  const { open, existing, people, weekDates } = input;
  const vars: { name: string; shift: PlanInput["open"][number]; person: PlanPerson }[] = [];
  const constraints: string[] = [], bounds: string[] = [], objective: string[] = [];
  let rows = 0;
  const row = (expression: string) => constraints.push(` c${rows++}: ${expression}`);
  const inWeek = new Set(weekDates);

  for (const person of people) {
    const fixed = existing.filter((s) => s.userIds.includes(person.userId));
    for (const shift of open) {
      if (shift.free < 1 || shift.userIds.includes(person.userId)) continue;
      if (!person.workDays.includes(weekdayOf(shift.date))) continue;
      if (fixed.some((f) => clash(f, shift)) || !input.possible(shift.id, person.userId)) continue;
      vars.push({ name: "x" + vars.length, shift, person });
    }
  }
  if (!vars.length) return [];

  // Freie Plaetze
  for (const shift of open) {
    const own = vars.filter((v) => v.shift === shift);
    if (own.length) row(own.map((v) => v.name).join(" + ") + ` <= ${shift.free}`);
  }

  people.forEach((person, p) => {
    const own = vars.filter((v) => v.person === person);
    if (!own.length) return;
    const fixed = existing.filter((s) => s.userIds.includes(person.userId) && inWeek.has(s.date));
    for (let i = 0; i < own.length; i++) for (let j = i + 1; j < own.length; j++) if (clash(own[i].shift, own[j].shift)) row(`${own[i].name} + ${own[j].name} <= 1`);
    const regular = own.filter((v) => v.shift.kind === "REGULAR");
    const sum = (list: CheckShift[], f: (s: CheckShift) => number) => list.reduce((t, s) => t + f(s), 0);
    for (const date of new Set(regular.map((v) => v.shift.date))) {
      const used = sum(fixed.filter((s) => s.date === date && s.kind === "REGULAR"), netMinutes);
      row(regular.filter((v) => v.shift.date === date).map((v) => `${netMinutes(v.shift)} ${v.name}`).join(" + ") + ` <= ${Math.max(0, MAX_DAY_MINUTES - used)}`);
    }
    if (regular.length) row(regular.map((v) => `${netMinutes(v.shift)} ${v.name}`).join(" + ") + ` <= ${Math.max(0, MAX_WEEK_MINUTES - sum(fixed.filter((s) => s.kind === "REGULAR"), netMinutes))}`);
    // Abweichung von der Vertragszeit dieser Woche, in Minuten
    const already = sum(fixed, creditedMinutes);
    row(own.map((v) => `${creditedMinutes(v.shift)} ${v.name}`).join(" + ") + ` + u${p} - o${p} = ${Math.round(person.targetMinutes - already)}`);
    bounds.push(` 0 <= o${p} <= ${Math.round(Math.max(input.overtimeMinutes, already - person.targetMinutes, 0))}`, ` u${p} >= 0`);
    objective.push(`+ ${W.over / 60} o${p}`, `+ ${W.under / 60} u${p}`);
  });

  for (const v of vars) {
    const saturday = weekdayOf(v.shift.date) === 6 ? W.saturday * v.person.recentSaturdays : 0;
    objective.push(`${saturday - W.slot < 0 ? "-" : "+"} ${Math.abs(saturday - W.slot)} ${v.name}`);
  }

  // Mindestbesetzung: ein Fehlbedarf bleibt moeglich, ist aber sehr teuer.
  const all = [...open, ...existing.filter((s) => !open.some((o) => o.id === s.id))];
  let g = 0;
  for (const need of input.needs) for (const [start, end] of segments(need, all)) {
    const covers = (s: CheckShift) => s.start <= start && s.end >= end;
    const have = new Set<string>();
    for (const s of open) if (covers(s)) for (const u of s.userIds) if (satisfies(need.rule.qualification, people.find((p) => p.userId === u)?.qualifications ?? [])) have.add(u);
    const missing = need.rule.minCount - have.size;
    if (missing <= 0) continue;
    const helpers = vars.filter((v) => covers(v.shift) && satisfies(need.rule.qualification, v.person.qualifications));
    if (!helpers.length) continue;
    row(helpers.map((v) => v.name).join(" + ") + ` + g${g} >= ${missing}`);
    objective.push(`+ ${((W.need * (end - start)) / 600).toFixed(3)} g${g}`);
    bounds.push(` 0 <= g${g} <= ${missing}`);
    g++;
  }

  const lp = `Minimize\n obj: ${objective.join("\n  ")}\nSubject To\n${constraints.join("\n")}\nBounds\n${bounds.join("\n")}\nBinary\n ${vars.map((v) => v.name).join("\n ")}\nEnd\n`;
  const { status, values } = await solve(lp);
  if (!["Optimal", "Time limit reached"].includes(status)) return [];
  return vars.filter((v) => (values[v.name] ?? 0) > 0.5).map((v) => ({ shiftId: v.shift.id, userId: v.person.userId }));
}
