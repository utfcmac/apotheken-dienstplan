"use client";

import { useState } from "react";
import { signOut } from "next-auth/react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ErrorMessage, json } from "@/components/workforce/client";

export function PasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [error, setError] = useState<Error | null>(null), [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Passwort ändern</DialogTitle><DialogDescription>Danach meldest du dich auf allen Geräten neu an und richtest Benachrichtigungen und Kalender-Link neu ein. Mindestens 12 Zeichen, Groß- und Kleinbuchstaben und eine Zahl.</DialogDescription></DialogHeader>
        <form className="space-y-4" onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setError(null);
          if (f.get("next") !== f.get("repeat")) return setError(new Error("Die neuen Passwörter stimmen nicht überein."));
          setBusy(true);
          try {
            await json("/api/me/password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ current: f.get("current"), next: f.get("next") }) });
            await signOut({ callbackUrl: "/login" });
          } catch (x) { setError(x as Error); setBusy(false); }
        }}>
          <label className="block text-sm">Aktuelles Passwort<Input name="current" type="password" autoComplete="current-password" required /></label>
          <label className="block text-sm">Neues Passwort<Input name="next" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
          <label className="block text-sm">Neues Passwort wiederholen<Input name="repeat" type="password" autoComplete="new-password" required /></label>
          <ErrorMessage error={error} />
          <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Abbrechen</Button><Button disabled={busy}>Passwort ändern</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
