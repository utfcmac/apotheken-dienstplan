import type { Metadata, Viewport } from "next";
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

export const viewport: Viewport = { themeColor: "#c4122f" };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="de" suppressHydrationWarning>
      <body className="antialiased">{children}</body>
    </html>
  );
}
