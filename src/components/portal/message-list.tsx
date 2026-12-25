"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { format } from "date-fns";
import { de } from "date-fns/locale";
import {
  Mail,
  MailOpen,
  Trash2,
  RotateCcw,
  MailPlus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ErrorMessage, json } from "@/components/workforce/client";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { refreshMessageCounts } from "@/lib/hooks/use-unread-count";
import { ComposeMessage } from "./compose-message";

/** Das Kästchen bleibt klein, reagiert aber auch auf Finger daneben. */
const TIPPFLAECHE = "relative after:absolute after:-inset-3";

const endgueltig = (anzahl: number) =>
  anzahl === 1 ? "Die Nachricht lässt sich danach nicht wiederherstellen." : `${anzahl} Nachrichten lassen sich danach nicht wiederherstellen.`;

interface Recipient {
  userId: string;
  isRead: boolean;
  isDeleted: boolean;
  user?: {
    id: string;
    firstName: string;
    lastName: string;
  };
}

interface MessageItem {
  id: string;
  subject: string;
  body: string;
  createdAt: string;
  sender: {
    id: string;
    firstName: string;
    lastName: string;
    profileImage: string | null;
  };
  recipients: Recipient[];
  hiddenRecipients?: number;
}

interface Props {
  folder: "inbox" | "sent" | "trash";
}

export function MessageList({ folder }: Props) {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [composeOpen, setComposeOpen] = useState(false);

  const { data, isLoading, error } = useQuery<{ messages: MessageItem[]; unreadCount?: number }>({
    queryKey: ["messages", folder],
    queryFn: () => json(`/api/messages?folder=${folder}`),
  });

  const messages = data?.messages ?? [];

  // Ein Teil kann schon geändert sein: Liste neu laden und den Fehler nennen.
  function fehlgeschlagen(e: Error) {
    refreshMessageCounts(queryClient);
    toast.error(e.message);
  }

  const patchMutation = useMutation({
    mutationFn: async ({ ids, patch }: { ids: string[]; patch: Record<string, boolean> }) => {
      await Promise.all(
        ids.map((id) =>
          json(`/api/messages/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(patch),
          })
        )
      );
    },
    onSuccess: (_result, { patch }) => {
      if (patch.isDeleted !== undefined) toast.success(patch.isDeleted ? "In den Papierkorb verschoben" : "Wiederhergestellt");
      refreshMessageCounts(queryClient);
      setSelected(new Set());
    },
    onError: fehlgeschlagen,
  });

  const deleteMutation = useMutation({
    mutationFn: ({ ids }: { ids: string[]; all: boolean }) =>
      json("/api/messages", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      }),
    onSuccess: (_result, { all }) => {
      refreshMessageCounts(queryClient);
      setSelected(new Set());
      toast.success(all ? "Papierkorb geleert" : "Endgültig gelöscht");
    },
    onError: fehlgeschlagen,
  });

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    if (selected.size === messages.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(messages.map((m) => m.id)));
    }
  }

  function isUnread(msg: MessageItem) {
    if (folder === "sent") return false;
    return msg.recipients?.[0]?.isRead === false;
  }

  const folderLabels = {
    inbox: "Posteingang",
    sent: "Gesendete",
    trash: "Papierkorb",
  };

  return (
    <div className="min-w-0 flex-1">
      {/* Header */}
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-[22px] leading-none font-[560] tracking-[-0.03em]">{folderLabels[folder]}</h1>
        <Button onClick={() => setComposeOpen(true)} className="gap-2">
          <MailPlus className="size-4" />
          Neue Nachricht
        </Button>
      </div>

      {/* Bulk actions */}
      {selected.size > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md bg-muted p-2">
          <span className="text-sm text-muted-foreground">
            {selected.size} ausgewählt
          </span>
          {folder === "inbox" && (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  patchMutation.mutate({ ids: Array.from(selected), patch: { isRead: true } })
                }
              >
                <MailOpen className="mr-1 size-4" />
                Gelesen
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  patchMutation.mutate({ ids: Array.from(selected), patch: { isDeleted: true } })
                }
              >
                <Trash2 className="mr-1 size-4" />
                Löschen
              </Button>
            </>
          )}
          {folder === "trash" && (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  patchMutation.mutate({ ids: Array.from(selected), patch: { isDeleted: false } })
                }
              >
                <RotateCcw className="mr-1 size-4" />
                Wiederherstellen
              </Button>
              <ConfirmDialog
                title="Endgültig löschen?"
                description={endgueltig(selected.size)}
                confirmLabel="Endgültig löschen"
                onConfirm={() => deleteMutation.mutate({ ids: Array.from(selected), all: false })}
              >
                <Button variant="ghost" size="sm" className="text-destructive" disabled={deleteMutation.isPending}>
                  <Trash2 className="mr-1 size-4" />
                  Endgültig löschen
                </Button>
              </ConfirmDialog>
            </>
          )}
        </div>
      )}

      {/* Message list */}
      {error ? (
        <ErrorMessage error={error} />
      ) : isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-md bg-muted" />
          ))}
        </div>
      ) : messages.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-16 text-muted-foreground">
          <Mail className="mb-3 size-10 text-muted-foreground" />
          <p className="text-sm">
            {folder === "inbox" && "Keine Nachrichten im Posteingang"}
            {folder === "sent" && "Keine gesendeten Nachrichten"}
            {folder === "trash" && "Papierkorb ist leer"}
          </p>
        </div>
      ) : (
        <div className="divide-y app-panel">
          {/* Select all */}
          {folder !== "sent" && <div className="flex items-center gap-3 px-4 py-2 bg-muted/50">
            <Checkbox
              className={TIPPFLAECHE}
              checked={selected.size === messages.length && messages.length > 0}
              onCheckedChange={toggleAll}
              aria-label="Alle auswählen"
            />
            <button
              onClick={toggleAll}
              className="py-1 text-xs text-muted-foreground hover:text-foreground dark:text-muted-foreground"
            >
              Alle auswählen
            </button>
            {folder === "trash" && (
              <div className="ml-auto">
                <ConfirmDialog
                  title="Papierkorb leeren?"
                  description={endgueltig(messages.length)}
                  confirmLabel="Papierkorb leeren"
                  disabled={deleteMutation.isPending}
                  onConfirm={() => deleteMutation.mutate({ ids: messages.map((m) => m.id), all: true })}
                >
                  <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" disabled={deleteMutation.isPending}>
                    <Trash2 className="mr-1 size-4" />
                    Papierkorb leeren
                  </Button>
                </ConfirmDialog>
              </div>
            )}
          </div>}

          {messages.map((msg) => {
            const unread = isUnread(msg);
            return (
              <div
                key={msg.id}
                className={cn(
                  "flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50",
                  unread && "bg-accent/50"
                )}
              >
                {folder !== "sent" && <Checkbox
                  className={TIPPFLAECHE}
                  checked={selected.has(msg.id)}
                  onCheckedChange={() => toggleSelect(msg.id)}
                  aria-label={"Auswählen: " + msg.subject}
                />}
                <Link
                  className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5 md:flex-nowrap"
                  href={`/portal/${folder}?id=${msg.id}`}
                >
                  {/* Unread indicator */}
                  <div className={cn("size-2 shrink-0 rounded-full", unread ? "bg-primary" : "bg-transparent")} />

                  {/* Sender/recipient */}
                  <div className="min-w-0 flex-1 truncate md:w-36 md:flex-none">
                    <span className={cn("text-sm", unread && "font-semibold")}>
                      {folder === "sent"
                        ? [
                            ...msg.recipients.map((r) =>
                              r.user ? `${r.user.firstName} ${r.user.lastName}` : "Unbekannt"
                            ),
                            ...(msg.hiddenRecipients ? [`+${msg.hiddenRecipients} weitere`] : []),
                          ].join(", ")
                        : `${msg.sender.firstName} ${msg.sender.lastName}`}
                    </span>
                  </div>

                  {/* Subject + preview */}
                  <div className="order-last w-full truncate pl-5 md:order-none md:w-auto md:min-w-0 md:flex-1 md:pl-0">
                    <span className={cn("text-sm", unread && "font-semibold")}>
                      {msg.subject}
                    </span>
                    <span className="ml-2 text-sm text-muted-foreground">
                      {msg.body.length > 80 ? msg.body.slice(0, 80) + "..." : msg.body}
                    </span>
                  </div>

                  {/* Date */}
                  <time className="shrink-0 text-xs text-muted-foreground">
                    {format(new Date(msg.createdAt), "dd. MMM yyyy, HH:mm", { locale: de })}
                  </time>
                </Link>
              </div>
            );
          })}
        </div>
      )}

      <ComposeMessage open={composeOpen} onOpenChange={setComposeOpen} />
    </div>
  );
}
