"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Pause, Plus, UserRoundSearch, Users, X } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";
import { json } from "@/components/workforce/client";
import { ReplacementDialog } from "@/components/workforce/replacement";
import { EmployeePicker } from "./employee-picker";
import { OwnTakeover, TakeoverBadge, TakeoverDialog, useTakeovers } from "./takeover";
import { plaetzeFehlen, UNBESETZT_RAHMEN, UNBESETZT_TEXT } from "./unbesetzt";
import type { ShiftData, ScheduleLayout } from "@/types/schedule";

interface ShiftCardProps {
  shift: ShiftData;
  onEdit: (shift: ShiftData) => void;
  /** Darf die angemeldete Person diese Schicht bearbeiten und besetzen? (aus shift.can) */
  canEdit: boolean;
  /** Current user's ID - needed for self-booking as employee */
  currentUserId?: string;
  /** If set, highlight shifts containing this user and dim others */
  highlightUserId?: string | null;
  /** Layout variant: LAYOUT_1 = shadow card, LAYOUT_2 = colored left border */
  layout?: ScheduleLayout;
  /** Whether to show shift titles */
  showTitle?: boolean;
  /** Whether to show pause information */
  showPauses?: boolean;
}

function getInitials(firstName: string, lastName: string): string {
  return `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase();
}

export function ShiftCard({
  shift,
  onEdit,
  canEdit,
  currentUserId,
  highlightUserId,
  layout = "LAYOUT_1",
  showTitle = true,
  showPauses = true,
}: ShiftCardProps) {
  const queryClient = useQueryClient();
  const [replacing, setReplacing] = useState(false);
  const requests = (useTakeovers(shift.scheduleId, !!(shift.can?.handle || shift.can?.request)) ?? []).filter((r) => r.shiftId === shift.id);
  const ownRequest = requests.find((r) => r.userId === currentUserId && r.kind === "TAKEOVER");
  const bookedCount = shift.occupiedCount ?? shift.bookings.length;
  const isFull = bookedCount >= shift.maxEmployees;
  // Wer ausfällt, steht noch in der Schicht, füllt sie aber nicht.
  const absentCount = shift.bookings.filter((b) => b.unavailable).length;
  const isCovered = isFull && absentCount === 0;
  const emptySlots = Math.max(0, shift.maxEmployees - bookedCount);
  const divisionColor = shift.division?.color ?? "#94a3b8";

  // Highlight logic: when a filter is active, dim cards that don't contain the user
  const hasHighlightUser = highlightUserId
    ? shift.bookings.some((b) => b.userId === highlightUserId)
    : false;
  const isDimmed = highlightUserId ? !hasHighlightUser : false;

  const hasPause = shift.pauseValue > 0;
  const pauseLabel =
    shift.pauseOption === "PER_HOUR"
      ? `${shift.pauseValue} Min/Std`
      : `${shift.pauseValue} Min/Schicht`;

  // Die Karte steht im Wochenplan und im Fenster des Monatsplans.
  function refreshPlans() {
    queryClient.invalidateQueries({ queryKey: ["mod-requests"] });
    queryClient.invalidateQueries({ queryKey: ["schedule"] });
    queryClient.invalidateQueries({ queryKey: ["branch-month"] });
  }

  // Book mutation
  const bookMutation = useMutation({
    mutationFn: async ({ userId, agreed }: { userId: string; agreed: boolean }) => {
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shiftId: shift.id, userId, agreed }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Fehler beim Buchen");
      }
      return res.json();
    },
    onSuccess: (result: { warnings?: string[] }, { agreed }) => {
      toast.success(agreed ? "Eingeteilt, springt ein" : "Mitarbeiter zugewiesen");
      if (result.warnings?.length) toast.warning("Bitte prüfen", { description: result.warnings.join(" · "), duration: 10000 });
      refreshPlans();
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  // Unbook mutation
  const unbookMutation = useMutation({
    mutationFn: async (userId: string) => {
      const res = await fetch("/api/bookings", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shiftId: shift.id, userId }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Fehler beim Abbuchen");
      }
      return res.json();
    },
    onSuccess: () => {
      toast.success("Mitarbeiter abgebucht");
      refreshPlans();
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  // Add place mutation
  const addPlaceMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/shifts/${shift.id}/places`, {
        method: "POST",
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Fehler beim Hinzufügen");
      }
      return res.json();
    },
    onSuccess: () => {
      toast.success("Platz hinzugefügt");
      refreshPlans();
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  // Leeren Platz entfernen; der letzte Platz einer Schicht bleibt.
  const removePlaceMutation = useMutation({
    mutationFn: () => json(`/api/shifts/${shift.id}/places`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Platz entfernt");
      refreshPlans();
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  function handleBook(userId: string, agreed: boolean) {
    bookMutation.mutate({ userId, agreed });
  }

  const isPending = bookMutation.isPending || unbookMutation.isPending || addPlaceMutation.isPending || removePlaceMutation.isPending;
  const bookedUserIds = shift.bookings.map((b) => b.userId);

  // Kann die angemeldete Person einen freien Platz anfragen?
  const canRequest =
    !canEdit &&
    !!shift.can?.request &&
    currentUserId &&
    !bookedUserIds.includes(currentUserId) &&
    ownRequest?.state !== "OPEN" &&
    !isFull;

  const isLayout1 = layout === "LAYOUT_1";
  const offeneBestätigungen = shift.bookings.filter((b) => !b.confirmedAt).length;

  return (
    <div
      data-ziel={"schicht-" + shift.id}
      className={cn(
        "group overflow-hidden rounded-[var(--radius)] border bg-card transition-colors",
        // Rangfolge: unbesetzt faellt auf, fehlende Bestätigung bleibt
        // dezent, vollstaendig besetzte Schichten bleiben ruhig.
        !isCovered && UNBESETZT_RAHMEN,
        isCovered && offeneBestätigungen > 0 && "border-dashed",
        canEdit && "hover:border-primary/50",
        isPending && "opacity-70 pointer-events-none",
        isDimmed && "opacity-40",
        highlightUserId && hasHighlightUser && "border-primary"
      )}
      style={
        isLayout1
          ? {}
          : { borderLeftWidth: "3px", borderLeftColor: divisionColor }
      }
    >
      {/* Header - clickable for edit */}
      <button
        type="button"
        className={cn(
          "w-full space-y-1 px-2.5 py-2 text-left -outline-offset-2",
          canEdit && "cursor-pointer transition-colors hover:bg-[var(--flaeche-kopf)]"
        )}
        onClick={() => canEdit && onEdit(shift)}
        disabled={!canEdit}
      >
        {/* Kopfzeile: Zeit zuerst, dann die Besetzung.
            Besetzte Schichten bleiben ruhig, unbesetzte tragen das Signal -
            im Dienstplan zaehlt die Luecke, nicht die erledigte Zeile. */}
        <div className="flex items-baseline justify-between gap-2">
          <span className="tabular text-[13px] leading-none font-semibold tracking-[-0.01em]">
            {shift.shiftFrom}
            <span className="text-muted-foreground">–</span>
            {shift.shiftTo}
          </span>
          <span
            className={cn(
              "tabular inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10.5px] leading-none font-medium",
              isCovered
                ? "bg-muted text-muted-foreground"
                : "bg-destructive/10 text-destructive"
            )}
            title={isCovered ? "Schicht vollständig besetzt" : plaetzeFehlen(emptySlots + absentCount)}
          >
            <Users className="size-3" />
            {Math.max(0, bookedCount - absentCount)}/{shift.maxEmployees}
          </span>
        </div>

        {/* Standort und Tätigkeit - Adresse, Treffpunkt und Hinweise
            stehen im Detailbereich, nicht auf jeder Karte. */}
        {shift.branch && (
          <div
            className="truncate text-[12.5px] leading-snug font-medium"
            title={shift.branch.name}
          >
            {shift.branch.name}
          </div>
        )}
        {shift.kind === "NIGHT_DUTY" && (
          <span className="inline-block rounded bg-accent px-1.5 py-0.5 text-[11px] font-medium text-accent-foreground">Notdienst</span>
        )}
        {(showTitle && shift.title) || shift.division ? (
          <div className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
            {shift.division && (
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: divisionColor }}
              />
            )}
            <span className="truncate">
              {[showTitle ? shift.title : null, shift.division?.title]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
        ) : null}

        {/* Nur der Hinweis, der eine Handlung ausloest. */}
        {!isCovered && <div className={cn("text-[11px]", UNBESETZT_TEXT)}>{plaetzeFehlen(emptySlots + absentCount)}</div>}
        {canEdit && isCovered && offeneBestätigungen > 0 && (
          <div className="text-[11px] text-muted-foreground">
            {shift.bookings.length === 1 ? "Noch nicht bestätigt" : `${offeneBestätigungen} noch nicht bestätigt`}
          </div>
        )}
        {showPauses && hasPause && (
          <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <Pause className="size-2.5" />
            {pauseLabel}
          </div>
        )}
      </button>

      {/* Anfragen: neben dem Kopf, nicht darin - Schaltflächen in einer Schaltfläche reagieren nicht überall. */}
        <div className="flex items-center gap-1.5 px-2.5 empty:hidden [&:not(:empty)]:pb-1.5">
          {shift.can?.handle && (
            <TakeoverBadge requests={requests.filter((r) => r.state === "OPEN" && r.can.decide)} />
          )}
          {!canEdit && ownRequest && currentUserId && !bookedUserIds.includes(currentUserId) && <OwnTakeover request={ownRequest} />}
        </div>

      {/* Content - employee slots */}
      <div className="space-y-0.5 px-2.5 pb-2">
        {/* Booked employees */}
        {shift.bookings.map((booking) => {
          const canUnbook = canEdit;
          return (
            <div
              key={booking.id}
              className={cn(
                "relative flex items-center gap-2 py-0.5 group/slot rounded-sm px-0.5 -mx-0.5",
                highlightUserId && booking.userId === highlightUserId && "bg-primary/10"
              )}
            >
              <Avatar size="sm">
                <AvatarFallback className="text-[9px]">
                  {getInitials(booking.user.firstName, booking.user.lastName)}
                </AvatarFallback>
              </Avatar>
              <span className="min-w-0 flex-1 text-[12px] leading-tight">
                <span className="block truncate" title={`${booking.user.firstName} ${booking.user.lastName}`}>{booking.user.firstName} {booking.user.lastName}</span>
                {booking.stepsIn && !booking.unavailable && <span className="block text-[11px] text-muted-foreground">springt ein</span>}
                {/* Nur für die Planung: zaehlt nicht als wirksame Besetzung. */}
                {booking.unavailable && (
                  canEdit
                    ? <button type="button" className="relative text-left text-[11px] font-medium text-destructive underline underline-offset-2 after:absolute after:-inset-1.5" onClick={() => setReplacing(true)}>Fällt aus – Ersatz suchen</button>
                    : <span className="text-[11px] font-medium text-destructive">Nicht verfügbar</span>
                )}
              </span>
              {canUnbook && (
                <ConfirmDialog
                  title="Zuweisung aufheben"
                  description={`${booking.user.firstName} ${booking.user.lastName} wird aus dieser Schicht entfernt. Der Platz ist danach wieder offen.`}
                  confirmLabel="Entfernen"
                  onConfirm={() => unbookMutation.mutate(booking.userId)}
                >
                <button
                  type="button"
                  className="absolute top-1 right-0 rounded-sm bg-card p-1 opacity-0 group-hover/slot:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:-my-1.5 [@media(hover:none)]:p-2.5 [@media(hover:none)]:opacity-100 transition-opacity text-muted-foreground hover:text-destructive"
                  title="Aus der Schicht entfernen"
                  aria-label={`${booking.user.firstName} ${booking.user.lastName} aus der Schicht entfernen`}
                >
                  {unbookMutation.isPending ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <X className="size-3" />
                  )}
                </button>
                </ConfirmDialog>
              )}
            </div>
          );
        })}

        {/* Empty slots */}
        {Array.from({ length: emptySlots }).map((_, i) => (
          <div key={`empty-${i}`} className="flex items-center gap-1">
            {canEdit ? (
              <EmployeePicker
                bookedUserIds={bookedUserIds}
                onSelect={handleBook}
                shiftId={shift.id}
              >
                <button
                  type="button"
                  className="-mx-1 flex w-full cursor-pointer items-center gap-2 rounded-sm px-1 py-0.5 text-left transition-colors hover:bg-muted"
                >
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-dashed border-border">
                    <Plus className="size-3 text-muted-foreground" />
                  </span>
                  <span className="text-[12px] text-muted-foreground">
                    Mitarbeiter zuweisen
                  </span>
                </button>
              </EmployeePicker>
            ) : canRequest && i === 0 ? (
              <TakeoverDialog shiftId={shift.id}>
                <button
                  type="button"
                  className="-mx-1 flex w-full cursor-pointer items-center gap-2 rounded-sm px-1 py-0.5 transition-colors hover:bg-muted"
                >
                  <span className="flex size-6 items-center justify-center rounded-full border border-dashed border-primary/50">
                    <Plus className="size-3 text-primary" />
                  </span>
                  <span className="text-[12px] font-medium text-primary">
                    Übernahme anfragen
                  </span>
                </button>
              </TakeoverDialog>
            ) : (
              <div className="flex items-center gap-2 py-0.5">
                <span className="flex size-6 items-center justify-center rounded-full border border-dashed border-border">
                  <span className="text-[10px] text-muted-foreground" aria-hidden="true">
                    ?
                  </span>
                </span>
                <span className="text-[12px] text-muted-foreground">Frei</span>
              </div>
            )}
            {canEdit && shift.maxEmployees > 1 && (
              <button
                type="button"
                className="-my-1 -mr-1.5 shrink-0 rounded-sm p-1.5 [@media(hover:none)]:-my-1.5 [@media(hover:none)]:p-2.5 text-muted-foreground transition-colors hover:text-destructive"
                title="Leeren Platz entfernen"
                aria-label="Leeren Platz entfernen"
                onClick={() => removePlaceMutation.mutate()}
              >
                <X className="size-3" />
              </button>
            )}
          </div>
        ))}

        {/* + Platz button for managers */}
        {canEdit && (
          <button
            type="button"
            className="flex w-full items-center gap-1.5 pt-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
            onClick={() => addPlaceMutation.mutate()}
          >
            <Plus className="size-3" />
            Platz
          </button>
        )}
        {canEdit && emptySlots > 0 && (
          <button type="button" className="flex w-full items-center gap-1.5 pt-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground" onClick={() => setReplacing(true)}>
            <UserRoundSearch className="size-3" />
            Wer kann?
          </button>
        )}
        {replacing && <ReplacementDialog shiftId={shift.id} onClose={() => setReplacing(false)} />}
      </div>
    </div>
  );
}
