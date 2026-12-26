import { createServer } from "http";
import { parse } from "url";
import next from "next";
import { Server as SocketIOServer, type Socket } from "socket.io";
import { decode } from "next-auth/jwt";
import { db } from "./src/lib/db";
import { CLIENT_ADDRESS, clientAddress } from "./src/lib/client-address";
import { deliverPending } from "./src/lib/delivery";
import { extendHolidays } from "./src/lib/holiday-calendar";
import { refreshSchoolHolidays } from "./src/lib/schulferien-laden";
import { isOwnOrigin } from "./src/lib/origin";
import { isLoginValid } from "./src/lib/access-end";
import { allowedRooms, type RealtimeSession } from "./src/lib/realtime";
import { announceSetupCode, configProblem } from "./src/lib/setup";


const dev = process.env.NODE_ENV !== "production";
// Bindeadresse im Container, nicht die oeffentliche Adresse. Der lokale Betrieb
// setzt 127.0.0.1, damit niemand sonst im Netz den Server erreicht.
const bindAdresse = process.env.BIND_ADDRESS || "0.0.0.0";
const port = parseInt(process.env.PORT || "3000", 10);

// Next bekommt hier bewusst keine Adresse: hinter dem Reverse Proxy steht die
// echte Domain im Host-Kopf. Nennt man Next "0.0.0.0", haelt es das fuer die
// eigene Adresse und schickt Weiterleitungen - etwa nach dem Abmelden - an
// https://0.0.0.0:3000 statt an die Domain.
// NEXT_DEV_WEBPACK=1 nutzen die Integrationstests (wie "next dev --webpack").
const app = next({ dev, ...(dev && process.env.NEXT_DEV_WEBPACK === "1" ? { webpack: true } : {}) });
const handle = app.getRequestHandler();

/** Groesser ist keine Anfrage der Anwendung; die groesste ist eine Kalenderdatei mit 500 KB. */
const MAX_BODY = 2 * 1024 * 1024;

/** Wie oft offene Verbindungen ohne besonderen Anlass neu bewertet werden. */
const RECHTE_PRUEFUNG_MS = 60_000;

// Die Session steckt im NextAuth-Cookie. Hinter HTTPS heisst es "__Secure-...".
const SESSION_COOKIES = [
  "__Secure-authjs.session-token",
  "authjs.session-token",
];

type SocketSession = RealtimeSession;

function parseCookies(header: string | undefined): Record<string, string> {
  if (!header) return {};
  return Object.fromEntries(
    header
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const index = part.indexOf("=");
        if (index === -1) return [part, ""];
        const value = part.slice(index + 1);
        try {
          return [part.slice(0, index), decodeURIComponent(value)];
        } catch {
          return [part.slice(0, index), value];
        }
      })
  );
}

/**
 * Prueft das Session-Cookie des Clients und ermittelt die Organisation.
 * Ohne gueltige Session kommt keine Socket-Verbindung zustande.
 */
async function authenticate(socket: Socket): Promise<SocketSession | null> {
  const secret = process.env.AUTH_SECRET;
  if (!secret) return null;

  const cookies = parseCookies(socket.handshake.headers.cookie);

  for (const name of SESSION_COOKIES) {
    const token = cookies[name];
    if (!token) continue;

    try {
      // salt entspricht in NextAuth v5 dem Cookie-Namen.
      const payload = await decode({ token, secret, salt: name });
      const userId = payload?.id as string | undefined;
      const loginId = payload?.login as string | undefined;
      if (!userId || !await isLoginValid(loginId)) continue;

      const member = await db.organizationMember.findFirst({
        where: { userId, user: { sessionVersion: (payload?.sv as number | undefined) ?? 0 }, isActive: true, isActivated: true, organization: { deletedAt: null } },
        orderBy: { joinedAt: "asc" },
        select: { organizationId: true },
      });
      if (!member) continue;

      return { userId, orgId: member.organizationId, sessionVersion: (payload?.sv as number | undefined) ?? 0, loginId };
    } catch {
      // Ungueltiges oder abgelaufenes Token -> naechstes Cookie probieren.
    }
  }

  return null;
}

app.prepare().then(async () => {
  // Erst hier: Next hat dann auch eine .env im Projektordner gelesen.
  const problem = configProblem(process.env);
  if (problem) {
    console.error("> Start abgebrochen: " + problem);
    process.exit(1);
  }
  if (process.env.DATABASE_URL?.includes("CHANGE_ME")) console.warn("> Achtung: Das Datenbankpasswort ist noch der Beispielwert. So wird es geaendert: ANLEITUNG.md, Abschnitt Sicherheit.");

  const httpServer = createServer((req, res) => {
    const refuse = (status: number) => {
      res.writeHead(status, { Connection: "close", "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Ungültige Anfrage." }));
    };
    let parsedUrl;
    try {
      parsedUrl = parse(req.url!, true);
    } catch {
      return refuse(400);
    }
    // Browser und App nennen die Laenge immer; ohne sie liesse sich die Grenze umgehen.
    if (req.headers["transfer-encoding"]) return refuse(411);
    if (Number(req.headers["content-length"] ?? 0) > MAX_BODY) return refuse(413);
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method!) && !isOwnOrigin(req.headers)) return refuse(403);
    // Ein Null-Zeichen kann die Datenbank nicht speichern, auch nicht als Suchwert.
    if (/%00/.test(req.url!)) return refuse(400);
    req.headers[CLIENT_ADDRESS] = clientAddress(req.socket.remoteAddress, req.headers);
    void handle(req, res, parsedUrl);
  });

  const io = new SocketIOServer(httpServer, {
    path: "/api/ws",
    // Gleiche Herkunft wie die App - keine fremden Webseiten.
    cors: { origin: false },
    allowRequest: (req, done) => done(null, isOwnOrigin(req.headers)),
  });

  const sessions = new WeakMap<Socket, SocketSession>();

  io.use(async (socket, nextFn) => {
    const session = await authenticate(socket).catch(() => null);
    if (!session) {
      nextFn(new Error("Nicht angemeldet"));
      return;
    }
    sessions.set(socket, session);
    nextFn();
  });

  /**
   * Raeume einer Verbindung an die aktuellen Rechte angleichen. Ohne gueltige
   * Mitgliedschaft wird die Verbindung getrennt; entzogene Standorte
   * werden verlassen. Laeuft bei der Verbindung, bei jedem
   * Client-Ereignis, nach Rechteaenderungen und regelmaessig.
   */
  async function abgleichen(socket: Socket): Promise<boolean> {
    const session = sessions.get(socket);
    if (!session) {
      socket.disconnect(true);
      return false;
    }
    const allowed = await allowedRooms(session);
    if (!allowed) {
      socket.disconnect(true);
      return false;
    }
    for (const room of [...socket.rooms]) {
      if (room === socket.id) continue;
      if (!allowed.has(room)) {
        socket.leave(room);
      }
    }
    for (const room of allowed) socket.join(room);
    return true;
  }

  async function alleAbgleichen(userIds?: string[]) {
    const wanted = userIds ? new Set(userIds) : null;
    for (const socket of io.of("/").sockets.values()) {
      const session = sessions.get(socket);
      if (wanted && (!session || !wanted.has(session.userId))) continue;
      try {
        await abgleichen(socket);
      } catch (error) {
        console.error("Echtzeit-Abgleich fehlgeschlagen", error);
      }
    }
  }

  io.on("connection", (socket) => {
    const session = sessions.get(socket)!;
    // Handler zuerst registrieren, damit fruehe Client-Ereignisse nicht verloren gehen.
    void abgleichen(socket).catch((error) => console.error("Echtzeit-Abgleich fehlgeschlagen", error));

    // Frueher trat jeder Client dem Organisationsraum bei. Die Raeume vergibt
    // jetzt allein der Server; die Nachricht bleibt ohne Wirkung.
    socket.on("join:org", async () => {
      await abgleichen(socket);
    });

  });

  await announceSetupCode();

  // Feiertage der Folgejahre rechtzeitig ergaenzen.
  const feiertage = () => void extendHolidays().catch((error) => console.error("Feiertage konnten nicht ergaenzt werden", error));
  feiertage();
  setInterval(feiertage, 24 * 60 * 60_000).unref();

  // Schulferien: woechentlich auffrischen, nach einem Fehlschlag am naechsten Tag erneut.
  const schulferien = () => void refreshSchoolHolidays().catch((error) => console.error("Schulferien konnten nicht geladen werden", error));
  schulferien();
  setInterval(schulferien, 24 * 60 * 60_000).unref();

  // Neue Nachrichten per Push und E-Mail zustellen.
  setInterval(() => void deliverPending().catch((error) => console.error("Zustellung fehlgeschlagen", error)), 5_000).unref();

  const pruefung = setInterval(() => void alleAbgleichen(), RECHTE_PRUEFUNG_MS);
  pruefung.unref();

  (globalThis as Record<string, unknown>).__socketIO = io;
  (globalThis as Record<string, unknown>).__refreshRealtime = alleAbgleichen;

  httpServer.listen(port, bindAdresse, () => {
    console.log(`> Ready on http://${bindAdresse}:${port}`);
  });
});
