"use client";

import { Building2, Clock, ScrollText, Umbrella } from "lucide-react";
import { cn } from "@/lib/utils";

export const SETTINGS_SECTIONS = [
  { key: "account", label: "Betrieb", icon: Building2 },
  { key: "time", label: "Stundenkonto", icon: Clock },
  { key: "absences", label: "Abwesenheiten", icon: Umbrella },
  { key: "audit", label: "Protokoll", icon: ScrollText },
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]["key"];

interface SettingsSidebarProps {
  activeSection: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
}

export function SettingsSidebar({
  activeSection,
  onSectionChange,
}: SettingsSidebarProps) {
  return (
    <aside className="w-56 shrink-0">
      <nav>
        <h3 className="mb-2 px-3 text-xs font-semibold text-muted-foreground">
          Einstellungen
        </h3>
        <ul className="space-y-0.5">
          {SETTINGS_SECTIONS.map((section) => {
            const Icon = section.icon;
            const active = activeSection === section.key;
            return (
              <li key={section.key}>
                <button
                  type="button"
                  onClick={() => onSectionChange(section.key)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                    active
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                >
                  <Icon className="size-4" />
                  <span>{section.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}
