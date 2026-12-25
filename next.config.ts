import type { NextConfig } from "next";

// Kein "standalone": Die App wird ueber den eigenen Server (server.ts)
// gestartet, damit Socket.io fuer Echtzeit-Updates mitlaeuft.
const nextConfig: NextConfig = {};

export default nextConfig;
