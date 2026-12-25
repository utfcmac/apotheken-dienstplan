# Apotheken-Dienstplan betreiben

## Starten
1. **Docker** installieren (unter Windows und macOS: Docker Desktop).
2. `.env.production.example` nach `.env` kopieren und alle `CHANGE_ME`-Werte durch Zufallswerte ersetzen, z. B. mit `openssl rand -base64 32`. Die `.env` nie weitergeben und nicht verlieren.
3. Im Projektordner:
   ```
   docker compose up -d --build
   ```
4. Im Browser **https://localhost** öffnen. Die Zertifikatswarnung ist lokal normal.

## Ersteinrichtung
1. Unter **/register** Betrieb und Administratorkonto anlegen. Danach ist die Registrierung automatisch gesperrt.
2. **Einstellungen → Abwesenheiten:** Bundesland für die Feiertage wählen.
3. **Einstellungen → Stundenkonto:** festlegen, ob erfasste Zeiten oder der Dienstplan zählen.
4. **Standorte:** Öffnungszeiten und Mindestbesetzung eintragen. „Mindestens 1 Apotheker“ ist vorbelegt.
5. **Mitarbeiter** anlegen, Einladungslinks weitergeben und je Person Qualifikation, Vertragszeit mit Arbeitstagen, Urlaubsanspruch und Anfangsstand des Stundenkontos hinterlegen.

Ohne Freigabe sehen Mitarbeitende nur ihre eigenen Schichten, Zeiten und Abwesenheiten. Freigaben stehen auf der Seite der jeweiligen Person.

## Dienstplan erstellen
1. Eine typische Woche anlegen. Verlangt eine Schicht eine Qualifikation, gilt sie für alle Plätze dieser Schicht.
2. **Automatisch besetzen** macht einen Vorschlag für offene Plätze; einzelne Zeilen lassen sich abwählen.
3. Hinweise über dem Plan prüfen: fehlende Mindestbesetzung, Ruhezeit unter 11 Stunden, mehr als 10 Stunden am Tag oder 48 in der Woche, fehlende Pausen, Überschreitung der Vertragszeit. Hinweise blockieren nichts.
4. **Woche kopieren** übernimmt die Woche in kommende Wochen, auch im Wechsel. Danach veröffentlichen.

Ein **Notdienst** darf 24 Stunden dauern (gleicher Beginn und gleiches Ende). Wie viele Stunden davon auf das Konto zählen, steht in der Schicht.

Drucken oder als PDF speichern: Ansicht „Mitarbeiter“ → „Drucken / PDF“.

## So rechnen die Konten
- Tagessoll = Wochenstunden geteilt durch die Zahl der Arbeitstage, nur an vereinbarten Arbeitstagen.
- Feiertage und genehmigte Abwesenheiten haben kein Soll. Bei „Überstundenabbau“ bleibt das Soll bestehen, das Konto sinkt.
- Der Kontostand reicht immer bis gestern.
- Eine geänderte Vertragszeit gilt ab ihrem Stichtag, frühere Monate bleiben gleich.

**Wichtig:** Die Prüfungen sind Planungshilfen und ersetzen keine arbeits-, tarif- oder apothekenrechtliche Prüfung. Nicht abgebildet sind unter anderem Jugendarbeitsschutz, Mutterschutz, Tarifzuschläge und halbe Feiertage.

## Passwort vergessen
Die Administration erstellt auf der Seite der Person einen Link zum Zurücksetzen (24 Stunden gültig). Das eigene Passwort ändert jede Person im Benutzermenü. E-Mails verschickt die Anwendung nicht.

## Backup
```
docker compose exec -T postgres pg_dump -U dienstplan dienstplan > backups/dienstplan-DATUM.sql
```
Die Datei enthält Personaldaten: verschlüsselt aufbewahren, nicht weitergeben.

## Aktualisieren
1. Backup ziehen.
2. `git pull` und `docker compose up -d --build`. Datenbankänderungen werden automatisch eingespielt.
3. `docker compose ps` muss die App als `healthy` zeigen.

## Stoppen
`docker compose down` – die Daten bleiben erhalten. **Nie** `docker compose down -v` ausführen, das löscht die Datenbank.
