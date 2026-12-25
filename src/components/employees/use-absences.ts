import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { json } from "@/components/workforce/client";
import type { AbsenceData, EmployeeOption } from "./absence-form";

export type FilterTab = "all" | "pending" | "approved" | "declined";

type AbsenceResponse = {
  absences: AbsenceData[];
  canManage: boolean;
  /** Eigene Person plus zugeordnete Personen, für die Einträge erlaubt sind. */
  people: EmployeeOption[];
  counts: Record<FilterTab, number>;
};

/** Abwesenheiten der eigenen und der zugeordneten Personen. Liste und Kalender teilen sich den Stand. */
export const useAbsences = (tab: FilterTab = "all") =>
  useQuery({
    queryKey: ["absences", tab],
    placeholderData: keepPreviousData,
    queryFn: () => json<AbsenceResponse>("/api/absences" + (tab === "all" ? "" : "?status=" + tab.toUpperCase())),
  });
