"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useAction } from "@/components/workforce/client";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MAX_CONTACTS, telHref } from "@/lib/contacts";

export type ContactEntry = { id: string; label: string; value: string; note: string | null };

const SUGGESTIONS = ["Notfallkontakt", "Privat", "Dienstlich", "Zweite E-Mail", "Anschrift"];
const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const linkOf = (value: string) => (isEmail(value) ? "mailto:" + value : telHref(value));

/** Kontaktangabe; Nummern und E-Mail-Adressen zum Antippen. */
export function ContactValue({ value }: { value: string }) {
  const href = linkOf(value);
  return href ? <a href={href} className="underline-offset-4 hover:underline">{value}</a> : <>{value}</>;
}

/** Weitere, frei benannte Kontaktangaben einer Person. */
export function ContactEntries({ memberId, entries, canEdit }: { memberId: string; entries: ContactEntry[]; canEdit: boolean }) {
  const action = useAction();
  const [form, setForm] = useState<ContactEntry | "new" | null>(null), [removing, setRemoving] = useState<ContactEntry | null>(null);
  const url = `/api/employees/${memberId}/contacts`;
  return (
    <>
      {entries.map((c) => (
        <div key={c.id} className="grid grid-cols-[120px_1fr] items-start">
          <span className="min-w-0 pr-2 text-sm break-words text-muted-foreground">{c.label}</span>
          <div className="flex min-w-0 items-start gap-3">
            <span className="min-w-0 text-sm break-words">
              <ContactValue value={c.value} />
              {c.note && <span className="block text-[13px] text-muted-foreground">{c.note}</span>}
            </span>
            {canEdit && (
              <span className="flex shrink-0 items-center gap-4 pt-1">
                <button type="button" onClick={() => setForm(c)} aria-label={c.label + " ändern"} className="relative text-muted-foreground after:absolute after:-inset-2 hover:text-foreground"><Pencil className="size-3" /></button>
                <button type="button" onClick={() => setRemoving(c)} aria-label={c.label + " löschen"} className="relative text-muted-foreground after:absolute after:-inset-2 hover:text-destructive"><Trash2 className="size-3" /></button>
              </span>
            )}
          </div>
        </div>
      ))}
      {canEdit && entries.length < MAX_CONTACTS && <Button size="sm" variant="outline" onClick={() => setForm("new")}><Plus className="size-3.5" />Weitere Angabe</Button>}
      {form && (
        <EntryForm
          entry={form === "new" ? null : form}
          busy={action.isPending}
          onClose={() => setForm(null)}
          onSave={(data) => action.mutate({ url: form === "new" ? url : `${url}/${form.id}`, method: form === "new" ? "POST" : "PATCH", data }, { onSuccess: () => setForm(null) })}
        />
      )}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(open) => { if (!open) setRemoving(null); }}
        title="Angabe löschen?"
        description={removing ? `${removing.label}: ${removing.value}` : ""}
        confirmLabel="Löschen"
        onConfirm={() => { if (removing) action.mutate({ url: `${url}/${removing.id}`, method: "DELETE", message: "Angabe gelöscht" }); }}
      />
    </>
  );
}

function EntryForm({ entry, busy, onClose, onSave }: { entry: ContactEntry | null; busy: boolean; onClose: () => void; onSave: (data: { label: string; value: string; note: string }) => void }) {
  const [label, setLabel] = useState(entry?.label ?? ""), [value, setValue] = useState(entry?.value ?? ""), [note, setNote] = useState(entry?.note ?? "");
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{entry ? "Angabe ändern" : "Weitere Angabe"}</DialogTitle>
          <DialogDescription>Steht nur im Personalprofil, nicht in der Ersatzsuche.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave({ label, value, note }); }}>
          <div className="space-y-1.5">
            <Label htmlFor="kontakt-bezeichnung">Bezeichnung</Label>
            <Input id="kontakt-bezeichnung" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={50} required />
            <div className="flex flex-wrap gap-1.5 pt-1" role="group" aria-label="Vorschläge für die Bezeichnung">
              {SUGGESTIONS.map((s) => <Button key={s} type="button" size="xs" variant={label === s ? "secondary" : "outline"} aria-pressed={label === s} onClick={() => setLabel(s)}>{s}</Button>)}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="kontakt-angabe">Nummer, Adresse oder andere Angabe</Label>
            <Input id="kontakt-angabe" value={value} onChange={(e) => setValue(e.target.value)} maxLength={200} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="kontakt-hinweis">Name oder Hinweis (freiwillig)</Label>
            <Input id="kontakt-hinweis" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="z. B. Petra Muster, Schwester" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Abbrechen</Button>
            <Button disabled={busy || !label.trim() || !value.trim()}>Speichern</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
