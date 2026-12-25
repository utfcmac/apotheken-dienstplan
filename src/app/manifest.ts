import type { MetadataRoute } from "next";

/** Damit laesst sich die Anwendung auf dem Handy wie eine App installieren. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/", name: "Apotheken-Dienstplan", short_name: "Dienstplan", description: "Dienstplan, Abwesenheiten und Zeiterfassung", lang: "de",
    start_url: "/dashboard", scope: "/", display: "standalone", background_color: "#f8f4f3", theme_color: "#c4122f",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [{ name: "Dienstplan", url: "/schedule/employee" }, { name: "Zeiterfassung", url: "/time" }],
  };
}
