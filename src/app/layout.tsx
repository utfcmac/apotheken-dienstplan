import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { APP_NAME } from "@/components/layout/wortmarke";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: APP_NAME, template: "%s | " + APP_NAME },
  description: "Dienstplan, Abwesenheiten und Zeiterfassung für Apotheken",
  metadataBase: new URL(process.env.APP_URL || "http://localhost:3000"),
  icons: { apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Dienstplan", statusBarStyle: "default" },
  // Interne Anwendung: nicht in Suchmaschinen aufnehmen.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#25272d" };

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Jede Seite je Anfrage erzeugen: Der Einmalwert fuer Skripte (proxy.ts) laesst sich nicht vorab einsetzen.
  await connection();
  return (
    <html lang="de" suppressHydrationWarning>
      <body className="antialiased">{children}</body>
    </html>
  );
}
