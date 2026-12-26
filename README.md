# Apotheken-Dienstplan

Dienstplan, Abwesenheiten und Zeiterfassung für Apotheken – selbst gehostet. Externe Dienste braucht es nur für freiwillige Benachrichtigungen (Push, E-Mail).

Basiert auf [Schichtplaner](https://github.com/lennystepn-hue/schichtplaner) (MIT-Lizenz, siehe `LICENSE`).

## Technik
Next.js 16, React 19, TypeScript, PostgreSQL 18, Prisma 7, Socket.IO, Docker. Benötigt Node.js 26 LTS (ab 22.18 lauffähig).

Prisma bleibt bewusst auf Version 7: Version 8 ist eine Neuentwicklung mit anderer Abfragesprache.

## Betrieb
Installation, Backup und Aktualisierung stehen in [ANLEITUNG.md](ANLEITUNG.md).

## Android-App
Liegt in `android/` (Kotlin, Jetpack Compose, ab Android 8). Bauen mit Android Studio oder:
```bash
cd android
./gradlew testDebugUnitTest assembleDebug   # APK: app/build/outputs/apk/debug/
```
Mit `DIENSTPLAN_URL`, `DIENSTPLAN_EMAIL` und `DIENSTPLAN_PASSWORD` läuft zusätzlich ein Test gegen einen echten Server – nur mit Beispieldaten benutzen, er bestätigt eine Schicht.

GitHub baut und prüft die App bei jeder Änderung in `android/` (`.github/workflows/android.yml`). Die fertige APK und Bilder aller Ansichten hängen sieben Tage am jeweiligen Lauf unter „Actions“.

## Entwicklung
Schnellstart auf dem Mac mit Datenbank, Beispielapotheke und Emulator: `scripts/lokal-server.sh` und `scripts/lokal-app.sh`, siehe [ANLEITUNG.md](ANLEITUNG.md).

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
| `npm run db:testdaten` | Zeigt, welche weiteren Testdaten zur Beispielapotheke dazukämen; mit `-- --einspielen` schreibt es sie |
| `npm test` | Tests mit flüchtiger Datenbank, rührt keine echten Daten an |
| `npm run typecheck` | Typprüfung |
| `npm run lint` | Codeprüfung |
| `npm run build` | Produktionsbau |
