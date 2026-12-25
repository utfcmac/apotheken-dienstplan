import type { Metadata } from "next";
import { APP_NAME } from "@/components/layout/wortmarke";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: APP_NAME, template: "%s | " + APP_NAME },
  description: "Dienstplan, Abwesenheiten und Zeiterfassung für Apotheken",
  metadataBase: new URL(process.env.APP_URL || "http://localhost:3000"),
  // Interne Anwendung: nicht in Suchmaschinen aufnehmen.
  robots: { index: false, follow: false },
};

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
