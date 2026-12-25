# Apotheken-Dienstplan

Dienstplan, Abwesenheiten und Zeiterfassung für Apotheken – selbst gehostet. Externe Dienste braucht es nur für freiwillige Benachrichtigungen (Push, E-Mail).

Basiert auf [Schichtplaner](https://github.com/lennystepn-hue/schichtplaner) (MIT-Lizenz, siehe `LICENSE`).

## Technik
Next.js 16, React 19, TypeScript, PostgreSQL 18, Prisma 7, Socket.IO, Docker. Benötigt Node.js 26 LTS (ab 22.18 lauffähig).

Prisma bleibt bewusst auf Version 7: Version 8 ist eine Neuentwicklung mit anderer Abfragesprache.

## Betrieb
Installation, Backup und Aktualisierung stehen in [ANLEITUNG.md](ANLEITUNG.md).

## Entwicklung
```bash
cp .env.example .env      # Werte eintragen
npm install
npm run db:generate
npm run db:migrate
npm run db:seed           # optional: erfundene Beispielapotheke
npm run dev
```

| Befehl | Zweck |
|---|---|
| `npm test` | Tests mit flüchtiger Datenbank, rührt keine echten Daten an |
| `npm run typecheck` | Typprüfung |
| `npm run lint` | Codeprüfung |
| `npm run build` | Produktionsbau |
