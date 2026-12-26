<div align="center">

# 📅 Apotheken-Dienstplan

**Dienstplan, Abwesenheiten und Zeiterfassung für Apotheken – selbst gehostet**

[![Next.js](https://img.shields.io/badge/Next.js-16-black?style=flat-square&logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6-blue?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-4169E1?style=flat-square&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Android](https://img.shields.io/badge/Android-ab_8-3DDC84?style=flat-square&logo=android&logoColor=white)](#-android-app)
[![Lizenz: MIT](https://img.shields.io/badge/Lizenz-MIT-yellow.svg?style=flat-square)](LICENSE)

[Funktionen](#-funktionen) • [Ansichten](#-ansichten) • [Schnellstart](#-schnellstart) • [Android-App](#-android-app) • [Aufbau](#-aufbau) • [Anleitung](ANLEITUNG.md)

![Wochenplan mit Besetzungskurve, Schichten und einem Ausfall](docs/bilder/dienstplan-woche.png)

</div>

---

## 🎯 Überblick

Der **Apotheken-Dienstplan** zeigt auf einen Blick, wer wann arbeitet, wo jemand fehlt und wer einspringen kann. Die Leitung plant im Browser. Das Team sieht seine Schichten auf dem Handy, beantragt Urlaub und antwortet auf Anfragen.

### Warum dieser Dienstplan?

- 💊 **Für Apotheken gemacht**: Qualifikationen wie Apotheker, PTA und PKA, Mindestbesetzung und Notdienst sind eingebaut
- 🔴 **Lücken sofort sichtbar**: Unbesetzte Plätze und fehlende Mindestbesetzung sind rot
- 🤒 **Schnell Ersatz finden**: Bei einem Ausfall stehen die passenden und freien Personen gleich bereit
- 📱 **Am Computer und am Handy**: Alle Seiten passen sich an, dazu gibt es eine Android-App
- 🔒 **Daten bleiben im Haus**: Der Dienstplan läuft auf dem eigenen Server

## ✨ Funktionen

- 🗓️ **Dienstplan** – Woche, Monat und Ansicht je Mitarbeiter, Wochen kopieren, veröffentlichen und als Aushang drucken
- 📈 **Personen vor Ort** – eine Kurve je Tag zeigt, wann zu wenige Leute da sind, auch je Qualifikation
- 🪄 **Automatisch besetzen** – macht einen Vorschlag für offene Plätze, einzelne Zeilen lassen sich abwählen
- ⚠️ **Hinweise beim Planen** – Mindestbesetzung, Ruhezeiten, Pausen, lange Tage und Vertragszeit
- 🤝 **Ersatz und Tausch** – passende Personen fragen, die erste Zusage wird eingeteilt; Schichten zum Tausch anbieten
- 📞 **Anrufen und schreiben** – in der Ersatzsuche direkt anrufen oder WhatsApp und SMS mit fertigem Text öffnen
- 🏖️ **Abwesenheiten** – Urlaub, Krankheit und Fortbildung in Monat, Quartal und Jahr, mit Resturlaub, Feiertagen, Schulferien und Urlaubssperren
- ⏱️ **Zeiten und Stundenkonto** – stempeln oder den veröffentlichten Plan zählen lassen, Über- und Minusstunden melden
- 🔔 **Nachrichten** – im Programm, auf Wunsch auch per Push und E-Mail
- 📆 **Kalender** – persönlicher Link für Google, Apple und Outlook
- 📊 **Auswertung** – Stunden je Monat, Export für Excel
- 🏥 **Mehrere Standorte** – mit eigenen Öffnungszeiten, eigener Mindestbesetzung und Freigaben je Person

> Die Prüfungen sind Planungshilfen. Sie blockieren nichts und ersetzen keine arbeits-, tarif- oder apothekenrechtliche Prüfung.

## 📸 Ansichten

Alle Bilder zeigen eine erfundene Apotheke mit erfundenen Personen.

### Am Computer

| Startseite: was heute zu tun ist | Ersatz suchen: wer passt und frei ist |
|:---:|:---:|
| ![Startseite mit offenen Plätzen und Ausfällen](docs/bilder/startseite.png) | ![Auswahl möglicher Personen für eine ausgefallene Schicht](docs/bilder/ersatz-suchen.png) |
| **Monatsplan** | **Abwesenheiten mit Resturlaub** |
| ![Dienstplan für einen ganzen Monat](docs/bilder/dienstplan-monat.png) | ![Abwesenheiten des Teams in der Monatsansicht](docs/bilder/abwesenheiten.png) |

### Am Handy

Hier im Browser des Handys. Die ersten drei Bilder zeigen, was die Leitung sieht, das vierte die Sicht einer Person aus dem Team.

| Startseite | Wochenplan | Ersatz suchen | Einspringen |
|:---:|:---:|:---:|:---:|
| <img src="docs/bilder/handy-startseite.png" alt="Startseite am Handy" width="200"> | <img src="docs/bilder/handy-dienstplan.png" alt="Wochenplan am Handy" width="200"> | <img src="docs/bilder/handy-ersatz-suchen.png" alt="Ersatz für mehrere Schichten suchen" width="200"> | <img src="docs/bilder/handy-einspringen.png" alt="Anfrage zum Einspringen beantworten" width="200"> |

## 🚀 Schnellstart

### Mit Docker betreiben

```bash
# 1. Projekt holen
git clone https://github.com/utfcmac/apotheken-dienstplan.git
cd apotheken-dienstplan

# 2. Einstellungen anlegen und alle CHANGE_ME-Werte ersetzen
cp .env.production.example .env

# 3. Starten
docker compose up -d --build
```

Danach **https://localhost** öffnen. Ersteinrichtung, Backup und Aktualisierung stehen in der [Anleitung](ANLEITUNG.md).

### Mit Beispieldaten ausprobieren

Nötig sind Docker und Node.js 26 (ab 22.18 lauffähig).

```bash
scripts/lokal-server.sh
```

Das Skript legt eine erfundene Apotheke mit acht Personen an und startet den Dienstplan unter `http://localhost:17114`. Anmelden als `ina@example.org` (Leitung) oder `tom@example.org` (Mitarbeiter). Das Passwort steht als `DEMO_PASSWORD` in der Datei `.env`, die dabei entsteht.

## 📱 Android-App

Mitarbeitende sehen in der App ihre Schichten auch ohne Netz, sagen beim Einspringen zu oder ab, melden Abwesenheiten und stempeln. Geplant und genehmigt wird im Browser.

Der Code liegt in `android/` (Kotlin, Jetpack Compose, ab Android 8). Bauen mit Android Studio oder:

```bash
cd android
./gradlew testDebugUnitTest assembleDebug   # APK: app/build/outputs/apk/debug/
```

Mit `DIENSTPLAN_URL`, `DIENSTPLAN_EMAIL` und `DIENSTPLAN_PASSWORD` läuft zusätzlich ein Test gegen einen echten Server. Nur mit Beispieldaten benutzen, er bestätigt eine Schicht.

Bei jeder Änderung in `android/` auf `master` wird die App automatisch geprüft und gebaut. Die fertige APK und Bilder aller Ansichten hängen sieben Tage am jeweiligen Lauf unter „Actions“.

## 🧱 Aufbau

```
┌──────────────────────┐      ┌──────────────────────┐
│  Browser             │      │  Android-App         │
│  Computer und Handy  │      │  Kotlin, Compose     │
└──────────┬───────────┘      └──────────┬───────────┘
           └──────────────┬──────────────┘
                          │ HTTPS
┌─────────────────────────┼──────────────────────────┐
│  Eigener Server (Docker)│                          │
│               ┌─────────▼─────────┐                │
│               │  Caddy            │                │
│               └─────────┬─────────┘                │
│               ┌─────────▼─────────┐                │
│               │  Next.js          │                │
│               │  + Socket.IO      │                │
│               └─────────┬─────────┘                │
│               ┌─────────▼─────────┐                │
│               │  PostgreSQL       │                │
│               └───────────────────┘                │
└────────────────────────────────────────────────────┘
```

Externe Dienste sind freiwillig: Push, E-Mail und das Laden der Schulferien von [OpenHolidays](https://www.openholidaysapi.org/). WhatsApp öffnet sich nur auf Klick.

### Technik

| Bereich | Technik |
|---|---|
| Oberfläche | [Next.js 16](https://nextjs.org/), [React 19](https://react.dev/), [Tailwind CSS 4](https://tailwindcss.com/) |
| Sprache | [TypeScript 6](https://www.typescriptlang.org/) |
| Datenbank | [PostgreSQL 18](https://www.postgresql.org/) mit [Prisma 7](https://www.prisma.io/) |
| Sofortige Aktualisierung | [Socket.IO](https://socket.io/) |
| Automatisch besetzen | [HiGHS](https://highs.dev/) |
| Android-App | [Kotlin](https://kotlinlang.org/), [Jetpack Compose](https://developer.android.com/compose) |
| Betrieb | [Docker](https://www.docker.com/), [Caddy](https://caddyserver.com/) |

Prisma bleibt bewusst auf Version 7: Version 8 ist eine Neuentwicklung mit anderer Abfragesprache.

### Ordner

```
apotheken-dienstplan/
├── src/
│   ├── app/            # Seiten und Schnittstellen
│   ├── components/     # Bausteine der Oberfläche
│   └── lib/            # Regeln, Berechnungen, Rechte
├── android/            # Android-App
├── prisma/             # Datenbank und Beispieldaten
├── tests/              # Automatische Tests
├── scripts/            # Lokal ausprobieren
├── docs/bilder/        # Bildschirmfotos
├── server.ts           # Eigener Server mit Echtzeit
└── ANLEITUNG.md        # Einrichtung und Betrieb
```

## 🛠️ Entwicklung

Dafür läuft eine eigene PostgreSQL-Datenbank, die Zugangsdaten stehen in `.env`.

```bash
cp .env.example .env      # Werte eintragen
npm install
npm run db:generate
npm run db:migrate
npm run db:seed           # freiwillig: erfundene Beispielapotheke
npm run dev
```

| Befehl | Zweck |
|---|---|
| `npm run db:testdaten` | Zeigt, welche weiteren Testdaten zur Beispielapotheke dazukämen; mit `-- --einspielen` schreibt es sie |
| `npm test` | Tests mit flüchtiger Datenbank, rührt keine echten Daten an |
| `npm run typecheck` | Typprüfung |
| `npm run lint` | Codeprüfung |
| `npm run build` | Produktionsbau |

## 📄 Lizenz

MIT-Lizenz, siehe [LICENSE](LICENSE).

## 🙏 Dank

- [Schichtplaner](https://github.com/lennystepn-hue/schichtplaner) von lennystepn-hue – die Grundlage dieses Projekts (MIT-Lizenz)
- [OpenHolidays](https://www.openholidaysapi.org/) – Termine der Schulferien (Lizenz [ODbL](https://opendatacommons.org/licenses/odbl/))
