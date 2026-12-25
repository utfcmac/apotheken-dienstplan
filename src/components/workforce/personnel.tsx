"use client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { useCurrentMember } from "@/lib/hooks/use-current-member";
import { PHARMACY_QUALIFICATIONS } from "@/lib/defaults";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AccountPanel } from "./account";
import { json, useAction, selectClass, ErrorMessage } from "./client";
// Beschaeftigungsart und Sollstunden liefert der Server nur mit "Stammdaten bearbeiten" (sonst null).
type Person = { id: string; role: string; position: string | null; employmentType: string | null; qualifications: string[]; isActive: boolean; isActivated: boolean; permissions: { editPersonnel: boolean; admin: boolean } };
export function Personnel({ id }: { id: string }) {
  const query = useQuery({ queryKey: ["personnel", id], queryFn: () => json<Person>("/api/employees/" + id) }), action = useAction();
  const { data: me } = useCurrentMember(), admin = !!me?.access.isAdmin;
  const [invite, setInvite] = useState("");
  const p = query.data;
  if (!p) return <ErrorMessage error={query.error} />;
  const edit = p.permissions.editPersonnel, contract = p.employmentType !== null;
  return <>{contract && <AccountPanel memberId={id} editable={edit} />}<Card className="p-5"><h2 className="text-[16px] font-semibold tracking-[-0.02em]">Beschäftigung und Qualifikationen</h2><form key={JSON.stringify(p)} className="grid gap-4 sm:grid-cols-2" onSubmit={async e => { e.preventDefault(); const f = new FormData(e.currentTarget); await action.mutateAsync({ url: "/api/employees/" + id, method: "PATCH", data: { position: f.get("position"), employmentType: f.get("employmentType"), qualifications: String(f.get("qualifications")).split(",").map(s => s.trim()).filter(Boolean), ...(p.permissions.admin ? { isActive: f.get("active") === "true" } : {}) }, message: "Stammdaten gespeichert" }).catch(() => {}); }}>
    <label>Tätigkeit / Position<datalist id="berufe">{PHARMACY_QUALIFICATIONS.map(q => <option key={q} value={q} />)}</datalist><Input name="position" list="berufe" defaultValue={p.position || ""} disabled={!edit} maxLength={100} /></label>{contract && <><label>Beschäftigungsart<select name="employmentType" className={selectClass} defaultValue={p.employmentType ?? undefined} disabled={!edit}>{["Vollzeit", "Teilzeit", "Minijob", "Werkstudent", "Aushilfe"].map(t => <option key={t}>{t}</option>)}</select></label></>}<label>Status<select name="active" className={selectClass} defaultValue={String(p.isActive)} disabled={!p.permissions.admin}><option value="true">Aktiv</option><option value="false">Inaktiv</option></select></label><label className="sm:col-span-2">Qualifikationen (durch Komma getrennt)<Input name="qualifications" list="berufe" defaultValue={p.qualifications.join(", ")} disabled={!edit} /></label>{edit && contract && <Button className="justify-self-start" disabled={action.isPending}>Stammdaten speichern</Button>}</form>
    {admin && p.isActive && p.role !== "OWNER" && <div className="mt-4 space-y-2"><Button variant="outline" disabled={action.isPending} onClick={async () => { try { const data = await json<{url: string}>("/api/employees/" + id + "/invite", { method: "POST" }); setInvite(data.url); } catch (error) { toast.error(error instanceof Error ? error.message : "Einladung fehlgeschlagen."); } }}>{p.isActivated ? "Link zum Zurücksetzen des Passworts" : "Einladungslink erstellen"}</Button>{invite && <label className="block text-sm">{p.isActivated ? "24 Stunden" : "Sieben Tage"} gültig, einmal nutzbar. Diesen Link nur persönlich weitergeben.<Input value={invite} readOnly onFocus={e => e.target.select()} /></label>}</div>}
  </Card></>;
}
