"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarRange, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { dateLabel } from "@/components/workforce/client";
import type { ShiftData } from "@/types/schedule";
import { ShiftCard } from "./shift-card";
import { ShiftForm } from "./shift-form";
import { plaetzeFehlen } from "./unbesetzt";

/** Eine einzelne Schicht ausserhalb des Wochenplans: besetzen und bearbeiten mit denselben Bausteinen wie dort. */
export function ShiftDialog({ shift, weekHref, onClose }: { shift: ShiftData; weekHref: string; onClose: () => void }) {
  const [editing, setEditing] = useState(false);
  const missing = shift.missing ?? 0;
  /** Tastatur und Vorleseprogramm machen am Eintrag weiter, von dem das Fenster kam. */
  function focusEntry(event: Event) {
    event.preventDefault();
    [...document.querySelectorAll<HTMLElement>(`[data-shift="${shift.id}"]`)].find((entry) => entry.offsetParent)?.focus();
  }
  return (
    <>
      <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
        <DialogContent className="sm:max-w-md" onCloseAutoFocus={focusEntry}>
          <DialogHeader>
            <DialogTitle>{shift.date ? dateLabel(shift.date) : "Schicht"}, {shift.shiftFrom}–{shift.shiftTo}</DialogTitle>
            <DialogDescription>
              {missing > 0 ? `${plaetzeFehlen(missing)} noch.` : "Alle Plätze sind besetzt."}
            </DialogDescription>
          </DialogHeader>
          <ShiftCard shift={shift} canEdit={!!shift.can?.edit} onEdit={() => setEditing(true)} />
          <DialogFooter>
            <Button variant="outline" asChild>
              <Link href={weekHref}><CalendarRange className="size-4" />Im Wochenplan öffnen</Link>
            </Button>
            {shift.can?.edit && <Button onClick={() => setEditing(true)}><Pencil className="size-4" />Schicht bearbeiten</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {shift.can?.edit && <ShiftForm open={editing} onOpenChange={setEditing} scheduleId={shift.scheduleId} branchId={shift.branchId ?? null} shift={shift} />}
    </>
  );
}
