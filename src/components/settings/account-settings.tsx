"use client";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

interface Props { orgName: string; orgAddress: string; onUpdate: (data: Record<string, unknown>) => void; isSaving: boolean }

export function AccountSettings({ orgName, orgAddress, onUpdate, isSaving }: Props) {
  return (
    <div className="space-y-6">
      <div><h2 className="text-xl font-semibold">Betrieb</h2><p className="mt-1 text-sm text-muted-foreground">Name und Anschrift der Apotheke. Standorte, Öffnungszeiten und Mindestbesetzung stehen unter „Standorte“.</p></div>
      <Card className="p-6">
        <form key={orgName + orgAddress} className="max-w-md space-y-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); onUpdate({ name: f.get("name"), address: f.get("address") }); }}>
          <label className="block text-sm">Name<Input name="name" defaultValue={orgName} maxLength={200} required /></label>
          <label className="block text-sm">Adresse<Textarea name="address" defaultValue={orgAddress} maxLength={500} rows={3} /></label>
          <Button disabled={isSaving}>Speichern</Button>
        </form>
      </Card>
    </div>
  );
}
