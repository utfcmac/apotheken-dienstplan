"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Clock, Hand, MessageSquare, X, XCircle } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { json, useAction } from "@/components/workforce/client";
import { cn } from "@/lib/utils";

/** Antrag, wie die API ihn für die angemeldete Person ausgibt. */
export type TakeoverRequest = {
  id: string;
  kind: string;
  shiftId: string;
  /** Nur für eigene Antraege und für die Planung gesetzt. */
  userId: string | null;
  targetUserId: string | null;
  state: "OPEN" | "ACCEPTED" | "DECLINED";
  note: string | null;
  /** Name nur für Beteiligte und wer den Standortplan sehen darf. */
  user: { firstName: string; lastName: string } | null;
  /** Wer einen Tausch uebernehmen moechte - nur für die Planung. */
  target: { firstName: string; lastName: string } | null;
  can: { decide: boolean; volunteer: boolean; withdraw: boolean };
};

/** Antraege zu einem Wochenplan; die API liefert nur, was sichtbar ist. */
export function useTakeovers(scheduleId: string | undefined, enabled = true): TakeoverRequest[] | undefined {
  return useQuery({
    queryKey: ["mod-requests", scheduleId],
    queryFn: () => json<{ requests: TakeoverRequest[] }>(`/api/mod-requests?scheduleId=${scheduleId}`),
    enabled: enabled && !!scheduleId,
  }).data?.requests;
}

/** Offene Schicht anfragen, auf Wunsch mit einer Nachricht an die Leitung. children ist der Ausloeser. */
export function TakeoverDialog({ shiftId, children }: { shiftId: string; children: React.ReactNode }) {
  const action = useAction();
  const [open, setOpen] = useState(false), [note, setNote] = useState("");
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Übernahme anfragen</DialogTitle>
          <DialogDescription>Die Leitung bekommt deine Anfrage und entscheidet. Bis dahin bist du nicht eingeteilt.</DialogDescription>
        </DialogHeader>
        <label className="block space-y-1.5 text-sm">
          <span>Nachricht an die Leitung (freiwillig)</span>
          <Textarea value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} className="min-h-20 resize-none" />
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Abbrechen</Button>
          <Button
            disabled={action.isPending}
            onClick={() => action.mutate({ url: "/api/mod-requests", data: { shiftId, note: note.trim() || undefined }, message: "Übernahme angefragt" }, { onSuccess: () => { setOpen(false); setNote(""); } })}
          >
            Anfragen
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Stand der eigenen Anfrage. Genehmigte brauchen keinen Hinweis: Dann steht die Person in der Schicht. */
export function OwnTakeover({ request }: { request: TakeoverRequest }) {
  const action = useAction();
  if (request.state === "ACCEPTED") return null;
  const open = request.state === "OPEN", Icon = open ? Clock : XCircle;
  return (
    <span className="flex items-center gap-1.5">
      <Badge variant="secondary" className={cn("gap-1 px-1.5 py-0 text-[11px]", open ? "bg-warn/10 text-warn" : "bg-destructive/10 text-destructive")}>
        <Icon className="size-3" />
        {open ? "Übernahme angefragt" : "Anfrage abgelehnt"}
      </Badge>
      {open && (
        <ConfirmDialog
          title="Anfrage zurückziehen?"
          description="Die Leitung sieht deine Anfrage dann nicht mehr. Solange die Schicht frei ist, kannst du erneut anfragen."
          confirmLabel="Zurückziehen"
          disabled={action.isPending}
          onConfirm={() => action.mutate({ url: "/api/mod-requests/" + request.id, method: "DELETE", message: "Anfrage zurückgezogen" })}
        >
          <button type="button" className="-my-1 rounded-sm p-1.5 text-muted-foreground transition-colors hover:text-destructive [@media(hover:none)]:p-2.5" title="Anfrage zurückziehen" aria-label="Anfrage zurückziehen" disabled={action.isPending}>
            <X className="size-3" />
          </button>
        </ConfirmDialog>
      )}
    </span>
  );
}

/** Offene Anfragen einer Schicht, direkt in der Karte zu entscheiden. */
export function TakeoverBadge({ requests }: { requests: TakeoverRequest[] }) {
  if (!requests.length) return null;
  const label = `${requests.length} ${requests.length === 1 ? "Anfrage" : "Anfragen"}`;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="relative after:absolute after:-inset-2">
          <Badge variant="secondary" className="cursor-pointer gap-1 bg-warn/10 px-1.5 py-0 text-[11px] text-warn">
            <Hand className="size-3" />
            {label}
          </Badge>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <p className="border-b bg-muted/30 px-3 py-2 text-xs font-semibold">{label}</p>
        <div className="max-h-[300px] divide-y overflow-y-auto">
          {requests.map((r) => <TakeoverRow key={r.id} request={r} />)}
        </div>
      </PopoverContent>
    </Popover>
  );
}

const fullName = (p: { firstName: string; lastName: string }) => p.firstName + " " + p.lastName;

function TakeoverRow({ request: r }: { request: TakeoverRequest }) {
  const action = useAction(), swap = r.kind === "SWAP";
  const decide = (state: "ACCEPTED" | "DECLINED", message: string) => action.mutate({ url: "/api/mod-requests/" + r.id, method: "PATCH", data: { state }, message });
  const name = r.user ? fullName(r.user) : "Antrag";
  return (
    <div className={cn("flex items-start gap-2 px-3 py-2", action.isPending && "pointer-events-none opacity-60")}>
      <Avatar size="sm" className="mt-0.5">
        <AvatarFallback className="text-[9px]">{r.user ? (r.user.firstName.charAt(0) + r.user.lastName.charAt(0)).toUpperCase() : "?"}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1 text-xs">
        <p className="truncate font-medium">{name}</p>
        {swap && <p className="text-muted-foreground">{r.target ? "Tausch, Übernahme durch " + fullName(r.target) : "Tausch, noch ohne Übernahme"}</p>}
        {r.note && (
          <p className="mt-0.5 flex items-start gap-1 text-muted-foreground">
            <MessageSquare className="mt-0.5 size-3 shrink-0" />
            <span className="line-clamp-3">{r.note}</span>
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button size="icon-sm" variant="ghost" className="bg-ok/10 text-ok" title="Genehmigen" aria-label={name + ": genehmigen"} disabled={swap && !r.targetUserId} onClick={() => decide("ACCEPTED", "Antrag genehmigt")}>
          <Check className="size-3.5" />
        </Button>
        <DeclineRequest request={r} onConfirm={() => decide("DECLINED", "Antrag abgelehnt")}>
          <Button size="icon-sm" variant="ghost" className="bg-destructive/10 text-destructive" title="Ablehnen" aria-label={name + ": ablehnen"}>
            <X className="size-3.5" />
          </Button>
        </DeclineRequest>
      </div>
    </div>
  );
}

/** Rueckfrage vor dem Ablehnen einer Uebernahme oder eines Tauschs. */
export function DeclineRequest({ request: r, onConfirm, disabled, children }: { request: Pick<TakeoverRequest, "kind" | "user" | "target">; onConfirm: () => void; disabled?: boolean; children: React.ReactNode }) {
  const people = [r.user, r.target].filter((p) => p !== null).map(fullName).join(" und ") || "Die Person";
  return (
    <ConfirmDialog
      title={r.kind === "SWAP" ? "Tausch ablehnen?" : "Übernahme ablehnen?"}
      description={`${people} ${r.user && r.target ? "bekommen" : "bekommt"} eine Nachricht.${r.kind === "SWAP" ? " Die Schicht bleibt, wie sie ist." : ""}`}
      confirmLabel="Ablehnen"
      onConfirm={onConfirm}
      disabled={disabled}
    >
      {children}
    </ConfirmDialog>
  );
}

/** Zeigt im Wochenplan nur Schichten mit offenen Anfragen. */
export function TakeoverFilter({ enabled, onToggle, count }: { enabled: boolean; onToggle: (enabled: boolean) => void; count: number }) {
  if (!count) return null;
  return (
    <Button variant={enabled ? "default" : "outline"} size="sm" className="gap-1.5" aria-pressed={enabled} onClick={() => onToggle(!enabled)}>
      <Hand className="size-3.5" />
      Nur Anfragen
    </Button>
  );
}
