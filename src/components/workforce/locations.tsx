"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentMember } from "@/lib/hooks/use-current-member";
import { DEFAULT_OPENING_HOURS } from "@/lib/defaults";
import type { OpeningHours } from "@/lib/checks";
import { newRule, OpeningHoursEditor, StaffingRulesEditor, WEEKDAYS, type RuleDraft } from "./branch-rules";
import { json, useAction, ErrorMessage } from "./client";

type Location = {
  id: string;
  name: string;
  address: string | null;
  meetingPoint: string | null;
  notes: string | null;
  positions: string[];
  isActive: boolean;
  openingHours: OpeningHours;
  staffingRules: RuleDraft[];
};

/** Das Formular steht über der Liste und wäre sonst außerhalb des Bildes. */
const zumFormular = (el: HTMLDivElement | null) => el?.scrollIntoView({ behavior: "smooth", block: "start" });

/** Standorte. Anlegen und Ändern nur für Admins - die Pruefung liegt auf dem Server. */
export function Locations() {
  const query = useQuery({ queryKey: ["branches"], queryFn: () => json<{ branches: Location[] }>("/api/branches") });
  const action = useAction();
  const { data: me } = useCurrentMember();
  const admin = !!me?.access.isAdmin;
  // undefined: Formular zu, null: neuer Standort
  const [edit, setEdit] = useState<Location | null | undefined>();
  const [hours, setHours] = useState<OpeningHours>({}), [rules, setRules] = useState<RuleDraft[]>([]);
  const branches = query.data?.branches ?? [];

  function bearbeiten(b: Location | null) {
    setHours(b ? b.openingHours : DEFAULT_OPENING_HOURS);
    setRules(b ? b.staffingRules : [newRule()]);
    setEdit(b);
  }

  async function speichern(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    await action
      .mutateAsync({
        url: "/api/branches",
        method: edit ? "PATCH" : "POST",
        data: {
          ...(edit ? { id: edit.id } : {}),
          name: d.get("name"),
          address: d.get("address"),
          meetingPoint: d.get("meetingPoint"),
          notes: d.get("notes"),
          positions: String(d.get("positions")).split(",").map((s) => s.trim()).filter(Boolean),
          isActive: d.get("isActive") === "on",
          openingHours: hours,
          rules: rules.map(({ qualification, minCount, days, timeFrom, timeTo }) => ({ qualification, minCount, days, timeFrom, timeTo })),
        },
        message: edit ? "Standort gespeichert" : "Standort angelegt",
      })
      .then(() => setEdit(undefined))
      .catch(() => {});
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] leading-none font-[560] tracking-[-0.03em]">Standorte</h1>
        {admin && <Button onClick={() => bearbeiten(null)}>Standort anlegen</Button>}
      </div>
      <ErrorMessage error={query.error} />

      {admin && edit !== undefined && (
        <Card className="scroll-mt-20 p-4" ref={zumFormular}>
          <h3 className="text-[14px] font-semibold tracking-[-0.02em]">{edit ? edit.name + " bearbeiten" : "Neuer Standort"}</h3>
          <form key={edit?.id || "neu"} className="grid gap-4 sm:grid-cols-2" onSubmit={speichern}>
            <label>Name<Input name="name" defaultValue={edit?.name} maxLength={100} required /></label>
            <label>Adresse<Input name="address" defaultValue={edit?.address || ""} maxLength={500} /></label>
            <label>Treffpunkt<Input name="meetingPoint" defaultValue={edit?.meetingPoint || ""} maxLength={500} /></label>
            <label>Tätigkeiten (durch Komma getrennt)<Input name="positions" defaultValue={edit?.positions.join(", ")} /></label>
            <OpeningHoursEditor value={hours} onChange={setHours} />
            <StaffingRulesEditor value={rules} onChange={setRules} />
            <label className="sm:col-span-2">Hinweise<Textarea name="notes" defaultValue={edit?.notes || ""} maxLength={2000} /></label>
            <label className="flex items-center gap-2 sm:col-span-2"><input name="isActive" type="checkbox" defaultChecked={edit?.isActive ?? true} />Aktiver Standort</label>
            <div className="flex gap-2">
              <Button disabled={action.isPending}>Speichern</Button>
              <Button type="button" variant="outline" onClick={() => setEdit(undefined)}>Abbrechen</Button>
            </div>
          </form>
        </Card>
      )}

      {branches.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {branches.map((b) => (
            <Card className="p-4" key={b.id}>
              <div className="flex justify-between gap-3">
                <h3 className="text-[14px] font-semibold tracking-[-0.02em]">{b.name}{!b.isActive ? " (inaktiv)" : ""}</h3>
                {admin && <Button size="sm" variant="outline" onClick={() => bearbeiten(b)}>Bearbeiten</Button>}
              </div>
              <p className="tabular text-sm">{WEEKDAYS.map((name, i) => { const spans = b.openingHours[String(i + 1)]; return spans?.length ? <span key={name} className="mr-3 inline-block">{name} {spans.map((s) => s.join("–")).join(", ")}</span> : null; })}</p>
              {b.staffingRules.length > 0 && <p className="text-sm text-muted-foreground">Mindestens {b.staffingRules.map((r) => `${r.minCount} ${r.qualification ?? (r.minCount === 1 ? "Person" : "Personen")}`).join(", ")}</p>}
              {b.address && <p>{b.address}</p>}
              {b.meetingPoint && <p className="text-sm">Treffpunkt: {b.meetingPoint}</p>}
              {b.positions.length > 0 && <p className="text-sm text-muted-foreground">{b.positions.join(", ")}</p>}
              {b.notes && <p className="whitespace-pre-wrap text-sm">{b.notes}</p>}
            </Card>
          ))}
        </div>
      )}
      {query.isSuccess && !branches.length && (
        <p className="text-muted-foreground">{admin ? "Noch kein Standort angelegt." : "Dir ist noch kein Standort freigegeben."}</p>
      )}
    </section>
  );
}
