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
2. **Standorte** anlegen.
3. **Mitarbeiter** anlegen und Einladungslinks weitergeben.
4. In den **Einstellungen** das Bundesland für die Feiertage wählen.

Ohne Freigabe sehen Mitarbeitende nur ihre eigenen Schichten, Zeiten und Abwesenheiten. Freigaben stehen auf der Seite der jeweiligen Person.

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
