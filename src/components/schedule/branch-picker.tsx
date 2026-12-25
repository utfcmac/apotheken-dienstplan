"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Building2, ChevronRight } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorMessage, json } from "@/components/workforce/client";

type BranchOption = { id: string; name: string; isActive: boolean };

/**
 * Auswahl der Standorte, deren Plan die angemeldete Person sehen darf.
 * Ziel ist der Monatsplan oder der Wochenplan.
 */
export function BranchPicker({ href, title = "Standort wählen" }: { href: (branchId: string) => string; title?: string }) {
  const query = useQuery({
    queryKey: ["branches", "VIEW_SCHEDULE"],
    queryFn: () => json<{ branches: BranchOption[] }>("/api/branches?right=VIEW_SCHEDULE"),
  });
  const router = useRouter();
  // Bei nur einem Standort gibt es nichts zu wählen.
  const einziger = query.data?.branches.length === 1 ? href(query.data.branches[0].id) : null;
  useEffect(() => { if (einziger) router.replace(einziger); }, [einziger, router]);
  if (query.error) return <ErrorMessage error={query.error} />;
  if (!query.data || einziger) {
    return (
      <div className="app-panel mt-4 space-y-3 p-4" aria-busy="true">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }
  const branches = query.data.branches;
  return (
    <section className="space-y-3 pt-4">
      <h2 className="text-[20px] font-semibold tracking-[-0.03em]">{title}</h2>
      {!branches.length ? (
        <div className="app-panel p-5 text-[14px] text-muted-foreground">
          Für dich ist kein Standortplan freigegeben. Freigaben vergibt die Administration. Deine eigenen Einsätze findest du unter{" "}
          <Link href="/schedule/employee" className="font-medium text-primary underline-offset-4 hover:underline">Mein Dienstplan</Link>.
        </div>
      ) : (
        <div className="app-panel overflow-hidden">
          <ul className="divide-y divide-[var(--linie-fein)]">
                {branches.map((b) => (
                  <li key={b.id}>
                    <Link href={href(b.id)} className="flex items-center gap-3 px-4 py-3 text-[14px] transition-colors hover:bg-[var(--flaeche-kopf)]">
                      <Building2 className="size-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate font-medium">{b.name}</span>
                      {!b.isActive && <span className="text-[12px] text-muted-foreground">inaktiv</span>}
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </Link>
                  </li>
                ))}
              </ul>
        </div>
      )}
    </section>
  );
}
