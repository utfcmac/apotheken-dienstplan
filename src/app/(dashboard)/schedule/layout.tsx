import { PlanRahmen } from "@/components/schedule/plan-rahmen";

export const metadata = { title: "Dienstplan" };

/** Der Kopf liegt im Layout: er bleibt beim Blaettern und beim Wechsel der Ansicht stehen. */
export default function ScheduleLayout({ children }: { children: React.ReactNode }) {
  return <PlanRahmen>{children}</PlanRahmen>;
}
