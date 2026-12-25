import { APP_NAME } from "@/components/layout/wortmarke";

// Unter "Mitarbeiter" gilt die Vorlage des Hauptlayouts nicht mehr.
export const metadata = { title: { absolute: "Abwesenheiten | " + APP_NAME } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
