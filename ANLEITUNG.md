# Apotheken-Dienstplan betreiben

## Starten
1. **Docker** installieren (unter Windows und macOS: Docker Desktop).
2. `.env.production.example` nach `.env` kopieren und alle `CHANGE_ME`-Werte durch Zufallswerte ersetzen, z. B. mit `openssl rand -hex 32`. Mit den Beispielwerten startet der Server nicht. Die `.env` nie weitergeben und nicht verlieren.
3. Im Projektordner:
   ```
   docker compose up -d --build
   ```
4. Im Browser **https://localhost** öffnen. Die Zertifikatswarnung ist lokal normal.

## Auf dem eigenen Mac ausprobieren
Für den schnellen Blick ohne HTTPS und mit der erfundenen Beispielapotheke. Es ersetzt nicht den Betrieb oben. Nötig sind Docker und Node.js.
```
scripts/lokal-server.sh
```
- Danach **http://localhost:17114** öffnen und als `ina@example.org` (Leitung) oder `tom@example.org` (Mitarbeiter) anmelden. Das gemeinsame Passwort steht als `DEMO_PASSWORD` in der Datei `.env`, die beim ersten Start entsteht.
- Der Server ist nur auf diesem Rechner erreichbar. Beenden mit Strg+C, die Datenbank läuft weiter und behält ihre Daten: `docker stop dienstplan-lokal-db` hält auch sie an.

**Mehr Testdaten:** weitere erfundene Personen, Dienstpläne für acht Wochen zurück und acht voraus, Urlaub, Krankheit, Anträge, Arbeitszeiten und Nachrichten.
```
npm run db:testdaten                      # zeigt nur, was dazukäme
npm run db:testdaten -- --einspielen      # spielt es ein
```
- Vorhandene Einträge bleiben, wie sie sind. Ausgefüllt werden nur leere Felder: Handynummer und Beginn des Stundenkontos.
- Wochen, in denen schon Schichten stehen, lässt der Befehl aus. Leere Wochenpläne füllt er und veröffentlicht sie bis zur laufenden Woche, ohne Nachricht an jemanden. Pläne mit einer Notiz bleiben im Entwurf. Nur in den nächsten zehn Tagen kommen dort bis zu vier Schichten dazu, damit sich die Ersatzsuche mit Anrufen und WhatsApp ausprobieren lässt. Die Rufnummern sind für Film und Fernsehen reserviert und gehören niemandem.
- Er läuft einmal. Ein zweiter Aufruf ändert nichts.
- Eine frühere Fassung ließ auch leere Wochenpläne aus, dadurch standen Stundenkonten weit im Minus. Wer sie eingespielt hat, startet beide Befehle noch einmal: Leere vergangene Wochen bekommen Schichten und Arbeitszeiten. Fehlen dann noch Stunden, beginnt das Konto später.
- Es gehen keine E-Mails und keine Benachrichtigungen hinaus.
- Neuer Urlaub geht nur bis zum Jahresanspruch. Schon eingetragener Urlaub und offene Anträge zählen mit.
- Er läuft nur mit der Beispielapotheke auf diesem Rechner. In jedem anderen Betrieb bricht er ab.
- Rückgängig machen geht nur mit einer Sicherung, also vorher eine ziehen.
- Die neuen Personen melden sich mit demselben Passwort an, zum Beispiel `clara@example.org` mit der Rolle Manager.

**Android-App im Emulator:**
```
scripts/lokal-app.sh
```
- Startet den Emulator, baut die App aus dem aktuellen Code, installiert und öffnet sie. Nach jeder Änderung einfach erneut ausführen, die Anmeldung bleibt erhalten.
- Adresse in der App: `http://10.0.2.2:17114` – so heißt der eigene Rechner im Emulator. Fragt Android nach Geräten in der Nähe, „Erlauben“ wählen: Gemeint ist der Zugriff auf das eigene Netz.
- Einmalig nötig: Java ab Version 21 und die Android-Werkzeuge in `~/Library/Android/sdk` (`cmdline-tools`, `platform-tools`, `emulator`, `platforms;android-37.2`, `build-tools;37.0.0`, `system-images;android-37.2;default;arm64-v8a`).
- **Benachrichtigungen testen:** `scripts/lokal-app.sh --push` startet einen zweiten Emulator mit Google-Diensten (zusätzlich nötig: `system-images;android-37.2;google_apis;arm64-v8a`). In der `.env` müssen dafür die drei Firebase-Werte stehen. Nach dem Anmelden in der App „Einschalten“ wählen, dann kommt eine Probenachricht.

## Ersteinrichtung
1. Unter **/register** Betrieb und Inhaberkonto anlegen. Den **Einrichtungscode** dafür zeigt `docker compose logs app`. Er gilt bis zum nächsten Neustart, danach steht dort ein neuer. Ist der Betrieb angelegt, ist die Registrierung gesperrt.
2. **Einstellungen → Abwesenheiten:** Bundesland für die Feiertage wählen, bei Bedarf weitere Bundesländer für die Schulferien.
3. **Einstellungen → Stundenkonto:** festlegen, ob erfasste Zeiten oder der Dienstplan zählen.
4. **Standorte:** Öffnungszeiten und Mindestbesetzung eintragen. „Mindestens 1 Apotheker“ ist vorbelegt.
5. **Mitarbeiter** anlegen, Einladungslinks weitergeben und je Person Qualifikation, Vertragszeit mit Arbeitstagen, Urlaubsanspruch und Anfangsstand des Stundenkontos hinterlegen.
   - **Kontaktdaten:** Im Profil gibt es feste Felder für Handy und Telefon und unter **Weitere Angabe** beliebige weitere, zum Beispiel einen Notfallkontakt. Eintragen kann sie die Person selbst (Menü oben rechts oder unten links beim eigenen Namen → **Meine Kontaktdaten**) oder die Administration. Sehen können sie außerdem Manager mit dem Recht „Personalprofil ansehen“. Weitere Angaben erscheinen nie in der Ersatzsuche.

Mitarbeiter sehen ihre eigenen Schichten, Zeiten und Abwesenheiten. Dazu können sie offene Schichten und Tauschangebote an ihrem Standort sehen und anfragen, ohne Namen anderer. Ihr Standort ist der einzige des Betriebs, bei mehreren der, an dem sie zuerst eingeteilt werden. Diese Freigabe lässt sich einzeln entziehen und bleibt dann entzogen. Alle Freigaben stehen auf der Seite der jeweiligen Person.

## Dienstplan erstellen
1. Eine typische Woche anlegen. Verlangt eine Schicht eine Qualifikation, gilt sie für alle Plätze dieser Schicht.
2. **Automatisch besetzen** macht einen Vorschlag für offene Plätze und für Schichten, in denen jemand ausfällt („statt …“); einzelne Zeilen lassen sich abwählen.
3. Hinweise über dem Plan prüfen: fehlende Mindestbesetzung, Ruhezeit unter 11 Stunden, mehr als 10 Stunden am Tag oder 48 in der Woche, fehlende Pausen, Überschreitung der Vertragszeit. Hinweise blockieren nichts.
   - **Personen vor Ort:** Über den Schichten jedes Tages zeigt eine Kurve, wie viele Leute wann da sind. Rot schraffiert heißt: Mindestbesetzung nicht erreicht, die gestrichelte Linie ist die Mindestzahl aller Personen. Ein Klick öffnet den Tag mit einem Balken je Person und dem Weg zu „Wer kann?“. Im Monatsplan steht dieselbe Kurve als flaches Band. Die Linie braucht unter **Standorte** eine Regel mit leerer Qualifikation, zum Beispiel „mindestens 3“. Pausen haben im Plan keine Uhrzeit und sind nicht abgezogen.
4. **Woche kopieren** übernimmt die Woche in kommende Wochen, auch im Wechsel. Danach **Veröffentlichen**: Alle eingeteilten Mitarbeiter bekommen eine Nachricht.

Ein **Notdienst** darf 24 Stunden dauern (gleicher Beginn und gleiches Ende). Wie viele Stunden davon auf das Konto zählen, steht in der Schicht.

Im Wochenplan entfernt das **×** neben einem leeren Platz diesen Platz wieder. Ein Platz bleibt immer.

Drucken oder als PDF speichern: Ansicht „Mitarbeiter“ für die Woche oder Ansicht „Monat“ für den **Aushang** → „Drucken / PDF“. Auf dem Aushang stehen nur veröffentlichte Wochen. Wer ausfällt, fehlt dort ohne Hinweis, der Platz erscheint unter „Noch offen“.

## Ausfall und Ersatz
Schichten, in denen jemand ausfällt, zählen nicht zu den Stunden der Person. Beginnt ein Nachtdienst am Tag vor der Abwesenheit, zählt er mit. Der Plan zeigt ihn trotzdem als Ausfall. Übernimmt ihn jemand anderes, bekommt diese Person die Stunden.

1. Auf der Startseite **Ausfall eintragen**. Was die Leitung für andere einträgt, gilt sofort.
2. Unter **Ausfälle** stehen alle betroffenen Schichten der nächsten vier Wochen, bei längerem Ausfall auch die späteren (bis acht Wochen). **Ersatz suchen** zeigt nur Personen mit passender Qualifikation, die frei sind: zuerst ohne Bedenken, dann nach niedrigstem Stundenkonto.
3. Personen ankreuzen und fragen, oder direkt einteilen. Die erste Zusage wird automatisch eingeteilt, alle anderen Anfragen schließen sich. Gefragt werden kann nur in veröffentlichten Plänen.

Bei mehreren Schichten fragt **Ersatz für alle suchen** in einem Schritt: Jede Person bekommt eine Nachricht mit allen Schichten, die zu ihr passen, und sagt jede einzeln zu oder ab.

Für offene Plätze geht dasselbe im Wochenplan über **Wer kann?**.

**Anrufen oder schreiben:** Ist im Personalprofil eine Handy- oder Telefonnummer eingetragen, steht sie bei der Person. Ein Klick ruft an. **WhatsApp** und **SMS** öffnen die jeweilige App mit einem fertigen Text zur Schicht; abgeschickt wird dort von Hand. Der Text nennt weder die ausfallende Person noch einen Grund. Eine Zusage trägst du danach selbst ein, mit **Einteilen** oder **Hat zugesagt**. Unter **Nicht möglich** geht das auch bei Personen, die fachlich passen und nur zur selben Zeit schon arbeiten; der Text fragt dann nach einem Tausch. Nummern sieht nur, wer das Personalprofil der Person ansehen darf. Beim Klick auf WhatsApp gehen Nummer und Text an WhatsApp.

**Wenn jemand einspringt, der eigentlich nicht da ist:** Wer für die Zeit als „nicht verfügbar“ oder nur für andere Uhrzeiten eingetragen ist, steht unten unter **Eigentlich nicht da**, mit Grund. Du kannst diese Personen fragen; in der Anfrage steht dann ihre eigene Angabe als Erinnerung. Eingeteilt werden sie erst, wenn sie zusagen, oder wenn du nach einem Telefonat **Hat zugesagt** wählst. Dann bekommt die Person eine Nachricht, im Plan steht „springt ein“, und das Protokoll hält fest, wer die Zusage eingetragen hat. „Automatisch besetzen“ teilt diese Personen nie ein. Unter **Nicht möglich** steht, wer auch mit Zusage nicht geht, zum Beispiel wegen Krankheit, Urlaub oder fehlender Qualifikation. Will jemand aus dem Urlaub einspringen, kürze zuerst den Urlaub.

## Schichten anfragen und tauschen
Offene Schichten lassen sich auf der Startseite und im Wochenplan mit **Übernahme anfragen** anfragen, auf Wunsch mit einer Nachricht an die Leitung. Die Leitung entscheidet auf der Startseite oder direkt in der Schicht; **Nur Anfragen** zeigt im Wochenplan nur diese Schichten.

Jede eigene kommende Schicht lässt sich auf der Startseite oder in der Android-App **zum Tausch anbieten** und das Angebot wieder zurückziehen. Wer passend qualifiziert und frei ist und die Freigabe „Offene Schichten sehen und anfragen“ für diesen Standort hat, bekommt eine Nachricht ohne Namen und Grund. Kann niemand übernehmen, steht das nach dem Anbieten dabei. Übernommen wird im Browser unter **Anträge und Schichttausch**. Die Schicht wechselt erst, wenn die Leitung genehmigt. Wer sie selbst angefragt hat, muss sie danach nicht noch einmal bestätigen, außer Zeit oder Ort haben sich seit der Anfrage geändert.

## Urlaub
- Beim Eintragen und Genehmigen steht, ob die Mindestbesetzung noch reicht, welche Schichten betroffen sind, wer gleichzeitig fehlt und wie viel Urlaub übrig bleibt. Es wird gewarnt, nicht blockiert.
- **Abwesenheiten → Monat, Quartal und Jahr** zeigen das Team mit Feiertagen, Schulferien, Urlaubssperren und Resturlaub, im Monat mit einer Spalte je Tag. Mitarbeiter sehen dort nur sich selbst.
- In Monat und Quartal öffnet ein Klick auf einen freien Tag das Formular mit Person und Datum. Ein Klick auf einen Balken öffnet den Eintrag.
- Urlaubssperren stehen unter **Einstellungen → Abwesenheiten**.
- **Schulferien** erscheinen je Bundesland als Zeile (zum Beispiel HH, SH, NI) unter Abwesenheiten (Monat, Quartal, Jahr), nicht im Dienstplan. Das Bundesland der Feiertage ist immer dabei, bis zu vier weitere lassen sich dazu wählen. Feiertage und Sollstunden richten sich nur nach dem Bundesland der Feiertage.
  - Der Server lädt die Termine einmal pro Woche von [OpenHolidays](https://www.openholidaysapi.org/) (offene Daten, Lizenz [ODbL](https://opendatacommons.org/licenses/odbl/)). Er braucht dafür Zugang zu `openholidaysapi.org` und überträgt nur Bundesland und Zeitraum. Fällt der Dienst aus, bleiben die letzten Termine stehen. Das Laden lässt sich abschalten.
  - Ältere Einträge ohne Bundesland, die sich mit geladenen Ferien decken, zeigt die Einstellungsseite als Liste und entfernt sie auf Klick gesammelt.
  - Als Ersatz geht weiterhin eine Kalenderdatei (`.ics`) je Bundesland.
  - Nicht enthalten sind bewegliche Ferientage einzelner Schulen, abweichende Ferien auf Sylt, Föhr, Amrum, Helgoland und den Halligen sowie reine Berufsschultermine.

## Benachrichtigungen und Kalender
Jede Person stellt das selbst ein: unten auf den eigenen Namen, dann **Benachrichtigungen**.
- **Push:** auf dem jeweiligen Gerät einschalten. Nötig ist eine https-Adresse mit gültigem Zertifikat. Auf dem iPhone die Seite vorher über „Teilen → Zum Home-Bildschirm“ ablegen. Die Zustellung läuft verschlüsselt über den Dienst des Browser-Herstellers (Google, Apple, Mozilla oder Microsoft); der Server braucht dafür Internetzugang.
- **E-Mail:** erscheint erst, wenn in `.env` die Werte `SMTP_URL` und `MAIL_FROM` stehen. Der Link in jeder E-Mail führt direkt zum passenden Eintrag, dafür muss `APP_URL` stimmen.
- **Kalender:** persönlicher Link für Google, Apple oder Outlook. Wer ihn kennt, sieht die Dienste der Person. Er lässt sich jederzeit erneuern oder abschalten.

Gründe von Abwesenheiten und Zeitkorrekturen und Inhalte persönlicher Nachrichten verlassen den Dienstplan dabei nicht.

## Android-App
Mitarbeiter können in der App:
- ihre veröffentlichten Schichten der nächsten 60 Tage sehen (auch ohne Netz) und bestätigen,
- auf „Kannst du einspringen?“ antworten; eine Zusage teilt sofort ein,
- unter **Abwesenheit** Urlaub, Krankheit und anderes melden, offene Einträge zurückziehen und den Resturlaub sehen,
- Überstunden und Minusstunden melden, wenn der Dienstplan als geleistet gilt (siehe „Über- und Minusstunden ohne Stempeln“),
- ein- und ausstempeln, mit Pausen. Das braucht Internet, es zählt die Uhrzeit des Servers. Eine vergessene Stempeluhr zählt höchstens einen Tag und nie über den nächsten Eintrag hinaus; dazu kommt ein Hinweis. Korrigiert wird im Browser.

Planen, Genehmigen und Auswerten geht nur im Browser.
Angemeldet wird sich mit der Adresse des Dienstplans und denselben Zugangsdaten wie im Browser.

- Der Server muss vom Handy aus über **https** mit einem gültigen Zertifikat erreichbar sein. Mit `DOMAIN="localhost"` geht das nicht.
- Die Testversion („Dienstplan Test“) erlaubt zusätzlich `http://`-Adressen, nur zum Ausprobieren im eigenen Netz.
- Handy verloren? Im Browser auf den eigenen Namen, dann **Handys mit der App**. Ein neues Passwort meldet alle Handys ab, nach 60 Tagen ohne Nutzung endet die Anmeldung von selbst.

### Benachrichtigungen in der App einrichten (freiwillig)
Ohne diese Schritte funktioniert die App. Solange sie geöffnet ist, holt sie Neues alle 15 Sekunden und zeigt Entscheidungen der Leitung als Hinweis am unteren Rand. Ist sie geschlossen, meldet sie sich erst mit diesen Schritten von selbst.
1. Unter https://console.firebase.google.com ein Projekt anlegen. Google Analytics wird nicht gebraucht.
2. Im Projekt eine **Android-App** hinzufügen. Paketname der Testversion: `de.apothekendienstplan.app.test`, der späteren richtigen App: `de.apothekendienstplan.app`. Die angebotene Datei `google-services.json` herunterladen; sie kommt nicht in die App.
3. In den Projekteinstellungen unter **Dienstkonten** einen neuen privaten Schlüssel erzeugen. **Diese Datei ist geheim:** nicht verschicken, nicht hochladen.
4. In der `.env` auf dem Server eintragen und den Server neu starten:
   - `FIREBASE_SERVICE_ACCOUNT`: Inhalt der Schlüsseldatei als eine Zeile. Unter Linux: `base64 -w0 datei.json`, auf dem Mac: `base64 -i datei.json`
   - `FIREBASE_APP_ID`: in `google-services.json` der Wert `mobilesdk_app_id`
   - `FIREBASE_API_KEY`: in `google-services.json` der Wert `current_key`
5. In der App erscheint danach die Frage „Benachrichtigungen einschalten?“. Beim Einschalten kommt eine Probenachricht.

Titel und Text sind verschlüsselt, den Schlüssel kennen nur der Server und das jeweilige Handy. Google sieht, dass und wann ein Handy eine Nachricht bekommt, aber nicht was darin steht. Handys ohne Google-Play-Dienste bekommen keine Benachrichtigungen.

## Über- und Minusstunden ohne Stempeln
Dafür unter **Einstellungen → Stundenkonto** den „Veröffentlichten Dienstplan“ wählen. Der Plan gilt dann als geleistet, erfasste Zeiten zählen nicht mit.
1. Mitarbeiter melden Abweichungen unter **Zeiterfassung → Stundenabweichung melden** oder in der App unter **Stunden**: Tag, Dauer, Grund und ob sie länger oder kürzer gearbeitet haben.
2. Die Leitung entscheidet unter **Heute → Anträge bearbeiten**. Erst eine genehmigte Meldung ändert das Stundenkonto.
3. Die Leitung kann Stunden auch direkt eintragen: **Mitarbeiter → Person → Stunden eintragen**, zum Beispiel für ausgezahlte Überstunden.

Entscheiden dürfen Inhaber, Administration und Manager mit dem Personalrecht „Stammdaten bearbeiten“, Manager nicht über eigene Stunden. Genehmigte Einträge bleiben stehen; einen Irrtum gleicht ein Gegeneintrag aus.

## So rechnen die Konten
- Tagessoll = Wochenstunden geteilt durch die Zahl der Arbeitstage, nur an vereinbarten Arbeitstagen.
- Feiertage und genehmigte Abwesenheiten haben kein Soll. Bei „Überstundenabbau“ bleibt das Soll bestehen, das Konto sinkt.
- Der Kontostand reicht immer bis gestern. Über- und Minusstunden von heute zählen also ab morgen.
- Eine geänderte Vertragszeit gilt ab ihrem Stichtag, frühere Monate bleiben gleich.

**Wichtig:** Die Prüfungen sind Planungshilfen und ersetzen keine arbeits-, tarif- oder apothekenrechtliche Prüfung. Nicht abgebildet sind unter anderem Jugendarbeitsschutz, Mutterschutz, Tarifzuschläge und halbe Feiertage.

## Passwort vergessen
Die Administration erstellt auf der Seite der Person einen Link zum Zurücksetzen (24 Stunden gültig). Für Konten der Administration macht das nur der Inhaber. Das eigene Passwort ändert jede Person im Benutzermenü. Der Link kommt nicht per E-Mail, die Administration gibt ihn persönlich weiter.

Ein neues Passwort beendet alle Zugänge der Person: Browser, App, Kalender-Link und Benachrichtigungen. Kalender und Benachrichtigungen richtet sie danach neu ein.

## Mitarbeiter verlassen den Betrieb
1. **Mitarbeiter → Person → Aktionen → Deaktivieren:** Die Person kann sich nicht mehr anmelden. Ihre Schichten bis dahin bleiben im Plan, für die späteren suchst du Ersatz. Das lässt sich rückgängig machen.
2. **Endgültig löschen** steht danach an derselben Stelle. Das lässt sich nicht rückgängig machen. Die Rückfrage zeigt, was verschwindet und was bleibt.
   - **Es verschwinden** Name, Anmeldung, Kontaktdaten und Notfallkontakte, Abwesenheiten mit Gründen, Urlaubs- und Stundenkonto, Notizen, Anträge und empfangene Nachrichten. Künftige Schichten sind wieder offen.
   - **Es bleiben** vergangene Schichten, Arbeitszeiten und Nachrichten an andere. Statt des Namens steht dort „Gelöschtes Konto“, auch im Protokoll. War die Person an einem Tag abwesend und niemand eingesprungen, ist der Platz danach unbesetzt.
   - **Freitexte:** Der volle Name, die E-Mail-Adresse und die Handynummer werden in Notizen, Nachrichten und Schichttexten ersetzt. Vornamen, Abkürzungen und Spitznamen erkennt das Programm nicht. Trägt noch jemand denselben vollen Namen, bleibt er in Texten stehen.

Konten der Administration löscht nur der Inhaber. Das eigene Konto und das Inhaberkonto lassen sich nicht löschen.

**Aufbewahrungsfristen:** Nachweise über Arbeitszeiten müssen meist mindestens zwei Jahre aufbewahrt werden ([§ 16 Arbeitszeitgesetz](https://www.gesetze-im-internet.de/arbzg/__16.html), [§ 17 Mindestlohngesetz](https://www.gesetze-im-internet.de/milog/__17.html)), Lohnkonten sechs Jahre ([§ 41 Einkommensteuergesetz](https://www.gesetze-im-internet.de/estg/__41.html)). Lade vor dem Löschen die Arbeitszeiten herunter und bewahre die Datei geschützt auf, denn danach lassen sie sich niemandem mehr zuordnen. Das ist ein Hinweis und keine Rechtsberatung, im Zweifel frag dein Steuerbüro.

**Backups** enthalten die gelöschten Daten weiter. Lösche alte Backups nach einer festen Zeit. Spielst du ein älteres zurück, ist das Konto wieder da und muss noch einmal gelöscht werden.

## Sicherheit
- **Protokoll:** Unter **Einstellungen → Protokoll** steht, wer Konten, Rollen und Rechte geändert hat.
- **Konten der Administration** ändert, deaktiviert, löscht und setzt nur der Inhaber zurück. Auch den Einladungslink für ein neues Konto der Administration erstellt nur er. Die eigene E-Mail-Adresse ändert jede Person nur mit ihrem Passwort.
- **Zu viele falsche Passwörter:** Nach fünf Versuchen ist die Anmeldung von diesem Anschluss 15 Minuten gesperrt.
- **Sehr viele Nachrichten oder Anträge:** Je Person sind höchstens 60 Nachrichten und 60 Anträge oder Meldungen in einer Stunde möglich, denn jede geht auch per E-Mail und Push hinaus.
- **Eigener Reverse Proxy statt Caddy:** Er muss den Kopf `Host` oder `X-Forwarded-Host` mit der echten Adresse weitergeben, oder `APP_URL` muss stimmen. Sonst lehnt der Server Änderungen als „Ungültige Anfrage“ ab.
- **Der Server startet nicht** und meldet `AUTH_SECRET`: In der `.env` steht noch der Beispielwert oder ein zu kurzer. Neuen Wert mit `openssl rand -hex 32` erzeugen, eintragen und `docker compose up -d` ausführen. Danach melden sich alle neu an.
- **Datenbankpasswort ist noch der Beispielwert:** Neues Passwort mit `openssl rand -hex 32` erzeugen und an zwei Stellen setzen, zuerst in der Datenbank, dann als `POSTGRES_PASSWORD` in der `.env`:
  ```
  docker compose exec postgres psql -U dienstplan -c "ALTER USER dienstplan PASSWORD 'NEUES_PASSWORT'"
  docker compose up -d
  ```

## Backup
```
docker compose exec -T postgres pg_dump -U dienstplan dienstplan | openssl enc -aes-256-cbc -pbkdf2 -salt -out backups/dienstplan-DATUM.sql.enc
```
Der Befehl fragt nach einem Passwort und verschlüsselt die Datei damit, denn sie enthält Personaldaten. Das Passwort getrennt aufbewahren: Ohne es ist das Backup wertlos.

Zurückspielen in eine leere Datenbank:
```
openssl enc -d -aes-256-cbc -pbkdf2 -in backups/dienstplan-DATUM.sql.enc | docker compose exec -T postgres psql -U dienstplan dienstplan
```

## Aktualisieren
1. Backup ziehen.
2. `git pull`, dann `docker compose build --pull` und `docker compose up -d`. So kommen auch Sicherheitsupdates der Grundbausteine mit. Datenbankänderungen werden automatisch eingespielt.
3. `docker compose ps` muss die App als `healthy` zeigen.

## Stoppen
`docker compose down` – die Daten bleiben erhalten. **Nie** `docker compose down -v` ausführen, das löscht die Datenbank.
