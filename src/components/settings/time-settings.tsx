"use client";

import { Card } from "@/components/ui/card";

interface Props { timeSettings: { balanceSource: string }; onUpdate: (data: Record<string, unknown>) => void; isSaving: boolean }

const OPTIONS = [
  { value: "RECORDED", label: "Erfasste Zeiten", hint: "Es zählt, was gestempelt oder eingetragen wurde, Überstunden ergeben sich daraus. Tage ohne Erfassung erscheinen als Minus." },
  { value: "PLANNED", label: "Veröffentlichter Dienstplan", hint: "Für Betriebe ohne Zeiterfassung: Der Plan gilt als geleistet. Überstunden und Minusstunden melden Mitarbeitende mit Grund, die Leitung genehmigt. Von Hand oder per Stempeln erfasste Zeiten zählen nicht." },
];

export function TimeSettings({ timeSettings, onUpdate, isSaving }: Props) {
  return (
    <div className="space-y-6">
      <div><h2 className="text-xl font-semibold">Stundenkonto</h2><p className="mt-1 text-sm text-muted-foreground">Gilt für alle Personen und rückwirkend für das gesamte Konto.</p></div>
      <Card className="p-6">
        <fieldset className="space-y-4">
          <legend className="mb-3 font-medium">Grundlage der Berechnung</legend>
          {OPTIONS.map((o) => (
            <label key={o.value} className="flex items-start gap-3 text-sm">
              <input type="radio" name="balanceSource" className="mt-1" checked={timeSettings.balanceSource === o.value} disabled={isSaving} onChange={() => onUpdate({ timeSettings: { balanceSource: o.value } })} />
              <span><span className="block font-medium">{o.label}</span><span className="text-muted-foreground">{o.hint}</span></span>
            </label>
          ))}
        </fieldset>
      </Card>
    </div>
  );
}
