"use client";

import { useState } from "react";
import { berlinDate } from "@/lib/berlin";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Check, X } from "lucide-react";
import { json } from "@/components/workforce/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AbsenceImpact } from "./absence-impact";
import { useCurrentMember } from "@/lib/hooks/use-current-member";

// ---------- Types ----------

type AbsenceCategory = {
  id: string;
  name: string;
  color: string;
  isPaid: boolean;
};

type AbsenceData = {
  id: string;
  userId: string;
  categoryId: string;
  dateFrom: string;
  dateTo: string;
  note: string | null;
  status: "PENDING" | "APPROVED" | "DECLINED";
  user: {
    id: string;
    firstName: string;
    lastName: string;
  };
  category: AbsenceCategory;
  updatedAt: string;
  /** Vom Server: darf die angemeldete Person diesen Antrag entscheiden? */
  canDecide?: boolean;
};

type EmployeeOption = {
  userId: string;
  firstName: string;
  lastName: string;
};

interface AbsenceFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  absence?: AbsenceData | null;
  employees?: EmployeeOption[];
  /** Vorausgewaehlte Person bei neuen Eintraegen; ohne Angabe die eigene, leer: erst waehlen. */
  defaultUserId?: string;
  defaultDateFrom?: string;
  defaultDateTo?: string;
  title?: string;
}

// ---------- Helpers ----------

function calculateDays(from: string, to: string): number {
  const dateFrom = new Date(from);
  const dateTo = new Date(to);
  if (isNaN(dateFrom.getTime()) || isNaN(dateTo.getTime())) return 0;
  const diffTime = dateTo.getTime() - dateFrom.getTime();
  return Math.floor(diffTime / (1000 * 60 * 60 * 24)) + 1;
}

/** Rueckfrage vor dem Ablehnen eines Antrags. */
export const declineText = (user: { firstName: string; lastName: string } | null | undefined) => ({
  title: "Antrag ablehnen?", confirmLabel: "Ablehnen",
  description: `${user ? user.firstName + " " + user.lastName : "Die Person"} bekommt eine Nachricht, dass der Antrag abgelehnt wurde.`,
});

/** Hinweis nach dem Eintragen, wenn dadurch Schichten unbesetzt sind. */
export function replacementHint(result?: { affectedShifts?: number }) {
  const n = result?.affectedShifts ?? 0;
  return n ? { description: `${n} ${n === 1 ? "Schicht braucht" : "Schichten brauchen"} Ersatz – siehe Startseite unter „Ausfälle“.`, duration: 8000 } : undefined;
}

function getStatusBadge(status: string) {
  switch (status) {
    case "PENDING":
      return (
        <Badge className="bg-warn/10 text-warn dark:bg-warn/20 dark:text-warn">
          Ausstehend
        </Badge>
      );
    case "APPROVED":
      return (
        <Badge className="bg-ok/10 text-ok dark:bg-ok/20 dark:text-ok">
          Genehmigt
        </Badge>
      );
    case "DECLINED":
      return (
        <Badge className="bg-destructive/10 text-destructive dark:bg-destructive/20 dark:text-destructive">
          Abgelehnt
        </Badge>
      );
    default:
      return <Badge variant="secondary">{status}</Badge>;
  }
}

// ---------- Component ----------

export function AbsenceForm(props: AbsenceFormProps) {
  const { data: member } = useCurrentMember();
  if (!member) return null;
  return props.open ? <AbsenceEditor key={props.absence?.id || "new"} {...props} /> : null;
}
function AbsenceEditor({
  open,
  onOpenChange,
  absence,
  employees = [],
  defaultUserId,
  defaultDateFrom,
  defaultDateTo,
  title,
}: AbsenceFormProps) {
  const isEdit = !!absence;
  // Entschiedenes aendert nur, wer entscheiden darf.
  const readOnly = isEdit && absence.status !== "PENDING" && !absence.canDecide;
  const queryClient = useQueryClient();
  const { data: currentMember } = useCurrentMember();

  // Form state
  const [userId, setUserId] = useState(absence?.userId ?? defaultUserId ?? currentMember?.user.id ?? "");
  const forOther = userId !== currentMember?.user.id;
  const [categoryId, setCategoryId] = useState(absence?.categoryId || "");
  const [dateFrom, setDateFrom] = useState(
    absence?.dateFrom.slice(0,10) || defaultDateFrom || berlinDate()
  );
  const [dateTo, setDateTo] = useState(
    absence?.dateTo.slice(0,10) || defaultDateTo || berlinDate()
  );
  const [note, setNote] = useState(absence?.note || "");

  // Fetch categories
  const { data: categoriesData } = useQuery<{ categories: AbsenceCategory[] }>({
    queryKey: ["absence-categories"],
    queryFn: async () => {
      return json("/api/absences/categories");
    },
  });

  const categories = categoriesData?.categories ?? [];

  // Create mutation
  const createMutation = useMutation({
    mutationFn: async () => {
      return json<{ affectedShifts?: number }>("/api/absences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          categoryId,
          dateFrom,
          dateTo,
          note: note.trim() || undefined,
          // Eintraege fuer andere sind keine Antraege, sie gelten sofort.
          ...(forOther ? { status: "APPROVED" } : {}),
        }),
      });
    },
    onSuccess: (result: { affectedShifts?: number }) => {
      toast.success(forOther ? "Abwesenheit eingetragen" : "Antrag gesendet", replacementHint(result));
      queryClient.invalidateQueries();
      onOpenChange(false);
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });

  // Update mutation
  const updateMutation = useMutation({
    mutationFn: async (data: Record<string, unknown>) => {
      if (!absence) return;
      return json<{ affectedShifts?: number }>(`/api/absences/${absence.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, updatedAt: absence.updatedAt }),
      });
    },
    onSuccess: (result: { affectedShifts?: number } | undefined, { status }) => {
      toast.success(status === "APPROVED" ? "Abwesenheit genehmigt" : status === "DECLINED" ? "Abwesenheit abgelehnt" : "Abwesenheit aktualisiert", replacementHint(result));
      queryClient.invalidateQueries();
      onOpenChange(false);
    },
    onError: (error: Error) => {
      toast.error(error.message);
      queryClient.invalidateQueries();
    },
  });

  const isPending = createMutation.isPending || updateMutation.isPending;
  const days = calculateDays(dateFrom, dateTo);

  /** Gespeichert wird immer, was im Formular steht, auch beim Genehmigen. */
  function save(status?: "APPROVED") {
    if (!userId) {
      toast.error("Bitte eine Person wählen");
      return;
    }
    if (!categoryId) {
      toast.error("Bitte eine Kategorie wählen");
      return;
    }
    if (days <= 0) {
      toast.error("Das Ende liegt vor dem Beginn.");
      return;
    }
    if (isEdit) {
      updateMutation.mutate({
        categoryId,
        dateFrom,
        dateTo,
        note: note.trim() || null,
        ...(status && { status }),
      });
    } else {
      createMutation.mutate();
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    save();
  }

  function handleDecline() {
    if (!absence) return;
    updateMutation.mutate({ status: "DECLINED" });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>
              {title ?? (readOnly ? "Abwesenheit" : isEdit ? "Abwesenheit bearbeiten" : "Abwesenheit beantragen")}
            </DialogTitle>
            <DialogDescription>
              {readOnly
                ? "Darüber ist schon entschieden. Änderungen macht die Leitung."
                : isEdit
                ? "Zeitraum, Kategorie oder Notiz ändern."
                : forOther ? "Gilt sofort, eine Freigabe ist nicht mehr nötig." : "Dein Antrag geht an die Leitung."}
            </DialogDescription>
          </DialogHeader>

          <fieldset disabled={readOnly} className="mt-4 space-y-4">
            {/* Status badge for existing absences */}
            {isEdit && absence && (
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground">Status:</span>
                {getStatusBadge(absence.status)}
                {absence.user && (
                  <span className="text-sm text-muted-foreground ml-auto">
                    {absence.user.lastName}, {absence.user.firstName}
                  </span>
                )}
              </div>
            )}

            {/* Personenauswahl nur, wenn neben der eigenen Person weitere freigegeben sind */}
            {!isEdit && employees.length > 1 && (
              <div className="space-y-1.5">
                <Label>Mitarbeiter</Label>
                <Select value={userId} onValueChange={setUserId}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Mitarbeiter wählen" />
                  </SelectTrigger>
                  <SelectContent>
                    {employees.map((emp) => (
                      <SelectItem key={emp.userId} value={emp.userId}>
                        {emp.lastName}, {emp.firstName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Category select */}
            <div className="space-y-1.5">
              <Label>Kategorie</Label>
              <Select value={categoryId} onValueChange={setCategoryId} disabled={readOnly}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Kategorie wählen" />
                </SelectTrigger>
                <SelectContent>
                  {categories.map((cat) => (
                    <SelectItem key={cat.id} value={cat.id}>
                      <div className="flex items-center gap-2">
                        <span
                          className="size-3 rounded-full shrink-0"
                          style={{ backgroundColor: cat.color }}
                        />
                        <span>{cat.name}</span>
                        {!cat.isPaid && (
                          <span className="text-xs text-muted-foreground">
                            (unbezahlt)
                          </span>
                        )}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Date range */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="absence-from">Von</Label>
                <Input
                  id="absence-from"
                  type="date"
                  value={dateFrom}
                  onChange={(e) => {
                    setDateFrom(e.target.value);
                    // Das Ende wandert mit, sonst liegt es vor dem Beginn.
                    if (e.target.value > dateTo) setDateTo(e.target.value);
                  }}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="absence-to">Bis</Label>
                <Input
                  id="absence-to"
                  type="date"
                  min={dateFrom}
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  required
                />
              </div>
            </div>

            {/* Days count */}
            {days > 0 && (
              <p className="text-sm text-muted-foreground">
                {days} Kalendertag{days !== 1 ? "e" : ""}
              </p>
            )}

            {userId && (!isEdit || absence?.status === "PENDING") && <AbsenceImpact userId={userId} from={dateFrom} to={dateTo} categoryId={categoryId} excludeId={absence?.id} />}

            {/* Note */}
            <div className="space-y-1.5">
              <Label htmlFor="absence-note">Notiz (optional)</Label>
              <Textarea
                id="absence-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={readOnly ? "" : "Grund der Abwesenheit..."}
                rows={2}
                maxLength={500}
              />
            </div>
          </fieldset>

          <DialogFooter className="mt-6">
            <div className="flex w-full flex-wrap items-center gap-2">
              {/* Genehmigen/Ablehnen nur mit dem Recht für genau diese Person */}
              {isEdit && absence?.canDecide && absence.status === "PENDING" && (
                <div className="flex gap-2 mr-auto">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => save("APPROVED")}
                    disabled={isPending}
                    className="text-ok border-ok/40 hover:bg-ok/10 dark:hover:bg-ok/20"
                  >
                    <Check className="size-4" />
                    Genehmigen
                  </Button>
                  <ConfirmDialog {...declineText(absence.user)} disabled={isPending} onConfirm={handleDecline}>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isPending}
                      className="text-destructive border-destructive/40 hover:bg-destructive/10 dark:hover:bg-destructive/20"
                    >
                      <X className="size-4" />
                      Ablehnen
                    </Button>
                  </ConfirmDialog>
                </div>
              )}
              <div className="flex items-center gap-2 ml-auto">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenChange(false)}
                  disabled={isPending}
                >
                  {readOnly ? "Schließen" : "Abbrechen"}
                </Button>
                {!readOnly && <Button type="submit" disabled={isPending}>
                  {isPending && <Loader2 className="size-4 animate-spin" />}
                  {isEdit ? "Speichern" : forOther ? "Eintragen" : "Beantragen"}
                </Button>}
              </div>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export { getStatusBadge, calculateDays };
export type { AbsenceData, AbsenceCategory, EmployeeOption };
