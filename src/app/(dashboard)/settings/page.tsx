"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ShieldAlert, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { json } from "@/components/workforce/client";
import { useCurrentMember } from "@/lib/hooks/use-current-member";
import {
  SettingsSidebar,
  SETTINGS_SECTIONS,
  type SettingsSection,
} from "@/components/settings/settings-sidebar";
import { TimeSettings } from "@/components/settings/time-settings";
import { PeriodSettings } from "@/components/settings/period-settings";
import { SchoolHolidaySettings } from "@/components/settings/school-holiday-settings";
import { AbsenceSettings } from "@/components/settings/absence-settings";
import { AuditLog } from "@/components/settings/audit-log";
import { AccountSettings } from "@/components/settings/account-settings";

// ---------- Types ----------

type SettingsResponse = {
  organization: {
    id: string;
    name: string;
    address: string | null;
  };
  timeSettings: {
    balanceSource: string;
  };
  absenceCategories: {
    id: string;
    name: string;
    color: string;
    isPaid: boolean;
    isVacation: boolean;
    usesBalance: boolean;
  }[];
  holidays: {
    id: string;
    name: string;
    date: string;
    country: string;
    state: string | null;
  }[];
};

// ---------- Component ----------

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const { data: currentMember, isLoading: memberLoading } = useCurrentMember();
  const [activeSection, setActiveSection] =
    useState<SettingsSection>("account");

  const isAdmin =
    currentMember?.role === "OWNER" || currentMember?.role === "ADMIN";

  // Fetch settings
  const { data, isLoading, error } = useQuery<SettingsResponse>({
    queryKey: ["settings"],
    queryFn: async () => {
      return json("/api/settings");
    },
    enabled: isAdmin,
  });

  // Update settings mutation
  const updateMutation = useMutation({
    mutationFn: async (body: Record<string, unknown>) => {
      return json("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    },
    onSuccess: () => {
      toast.success("Einstellungen gespeichert");
      queryClient.invalidateQueries();
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });

  function handleUpdate(data: Record<string, unknown>, onError?: () => void) {
    updateMutation.mutate(data, { onError });
  }

  // Loading states
  if (memberLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // Access denied
  if (!isAdmin) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-3">
        <ShieldAlert className="size-12 text-muted-foreground/50" />
        <h2 className="text-xl font-semibold">Zugriff verweigert</h2>
        <p className="text-sm text-muted-foreground">
          Nur Administration und Inhaber können die Einstellungen bearbeiten.
        </p>
      </div>
    );
  }

  // Loading settings
  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // Error
  if (error || !data) {
    return (
      <Card className="p-6 text-center text-destructive">
        Fehler beim Laden der Einstellungen. Bitte versuche es erneut.
      </Card>
    );
  }

  // Land und Bundesland stehen am juengsten Feiertag; vergangene Jahre
  // behalten nach einem Wechsel das alte.
  const lastHoliday = data.holidays[data.holidays.length - 1];
  const holidayCountry = lastHoliday?.country ?? "DE";
  const holidayState = lastHoliday?.state ?? "";

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[22px] leading-none font-[560] tracking-[-0.03em]">Einstellungen</h1>
        <p className="text-sm text-muted-foreground">
          Betrieb, Stundenkonto, Abwesenheiten und Protokoll
        </p>
      </div>

      <div className="flex flex-col gap-4 md:flex-row md:gap-6">
        {/* Sidebar - hidden on mobile, shown on md+ */}
        <div className="hidden md:block">
          <SettingsSidebar
            activeSection={activeSection}
            onSectionChange={setActiveSection}
          />
        </div>

        {/* Mobile section selector */}
        <div className="md:hidden w-full">
          <select
            aria-label="Bereich"
            value={activeSection}
            onChange={(e) =>
              setActiveSection(e.target.value as SettingsSection)
            }
            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
          >
            {SETTINGS_SECTIONS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </div>

        {/* Content area */}
        <div className="flex-1 min-w-0">
          {activeSection === "time" && (
            <TimeSettings
              timeSettings={data.timeSettings}
              onUpdate={handleUpdate}
              isSaving={updateMutation.isPending}
            />
          )}

          {activeSection === "absences" && (
            <div className="space-y-6">
            <AbsenceSettings
              categories={data.absenceCategories}
              holidayCountry={holidayCountry}
              holidayState={holidayState}
              onUpdateSettings={handleUpdate}
              isSaving={updateMutation.isPending}
            />
            <SchoolHolidaySettings />
            <PeriodSettings />
            </div>
          )}

          {activeSection === "audit" && <AuditLog />}

          {activeSection === "account" && (
            <AccountSettings
              orgName={data.organization.name}
              orgAddress={data.organization.address ?? ""}
              onUpdate={handleUpdate}
              isSaving={updateMutation.isPending}
            />
          )}
        </div>
      </div>
    </div>
  );
}
