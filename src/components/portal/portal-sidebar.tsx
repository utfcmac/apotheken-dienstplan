"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  Inbox,
  Send,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

const messageLinks = [
  { key: "inbox", label: "Posteingang", href: "/portal/inbox", icon: Inbox },
  { key: "sent", label: "Gesendete", href: "/portal/sent", icon: Send },
  { key: "trash", label: "Papierkorb", href: "/portal/trash", icon: Trash2 },
];

export function PortalSidebar() {
  const pathname = usePathname();

  const { data } = useQuery<{ count: number }>({
    queryKey: ["messages", "unread-count"],
    queryFn: () => fetch("/api/messages/unread-count").then((r) => r.json()),
    refetchInterval: 30000,
  });

  const unreadCount = data?.count ?? 0;

  return (
    <aside className="w-full shrink-0 md:w-56">
      <nav className="space-y-6">
        {/* Messages section */}
        <div>
          <h3 className="mb-2 hidden md:block px-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Nachrichten
          </h3>
          <ul className="flex gap-1 md:block md:space-y-0.5">
            {messageLinks.map((link) => {
              const Icon = link.icon;
              const active = pathname === link.href;
              return (
                <li key={link.key} className="flex-auto">
                  <Link
                    href={link.href}
                    className={cn(
                      "flex items-center justify-center gap-1.5 rounded-md px-2 md:justify-start md:gap-2.5 md:px-3 py-2 text-sm font-medium transition-colors",
                      active
                        ? "bg-accent text-primary dark:text-primary"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground dark:text-muted-foreground dark:hover:bg-card dark:hover:text-muted-foreground"
                    )}
                  >
                    <Icon className="hidden size-4 shrink-0 sm:block" />
                    <span className="md:flex-1">{link.label}</span>
                    {link.key === "inbox" && unreadCount > 0 && (
                      <Badge variant="default" className="h-5 md:ml-auto min-w-5 justify-center rounded-full px-1.5 text-xs">
                        {unreadCount}
                      </Badge>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>

      </nav>
    </aside>
  );
}
