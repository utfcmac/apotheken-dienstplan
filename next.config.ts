import type { NextConfig } from "next";

// Kein "standalone": Die App wird ueber den eigenen Server (server.ts)
// gestartet, damit Socket.io fuer Echtzeit-Updates mitlaeuft.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Gilt fuer alle Antworten. Welche Skripte laufen duerfen, regelt src/proxy.ts.
  headers: async () => [{
    source: "/:path*",
    headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ],
  }],
};

export default nextConfig;
