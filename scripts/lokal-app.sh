#!/bin/bash
# Startet den Android-Emulator, baut die Testversion der App aus dem aktuellen Code,
# installiert sie dort und oeffnet sie. Eine vorhandene Anmeldung bleibt erhalten.
# Mit --push laeuft ein zweiter Emulator mit Google-Diensten, nur dort kommen Push-Nachrichten an.
set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${PORT:-17114}"
AVD="Dienstplan"
SERIAL="emulator-5580"
APP="de.apothekendienstplan.app.test"
IMAGE="system-images;android-37.2;default;arm64-v8a"
if [ "${1:-}" = "--push" ]; then
    AVD="DienstplanPush"
    SERIAL="emulator-5582"
    IMAGE="system-images;android-37.2;google_apis;arm64-v8a"
fi
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export JAVA_HOME="${APP_JAVA_HOME:-$(/usr/libexec/java_home -v 21+)}"
ADB="$ANDROID_HOME/platform-tools/adb"
EMULATOR="$ANDROID_HOME/emulator/emulator"

if [ ! -x "$ADB" ] || [ ! -x "$EMULATOR" ]; then
    echo "Android-Werkzeuge fehlen in $ANDROID_HOME, siehe ANLEITUNG.md." >&2
    exit 1
fi

if ! "$EMULATOR" -list-avds | grep -qx "$AVD"; then
    echo "Emulator wird angelegt ..."
    echo no | "$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager" create avd -n "$AVD" -k "$IMAGE" -d pixel_9
    # Eintippen mit der Tastatur des Rechners
    sed -i '' '/^hw.keyboard=/d' "$HOME/.android/avd/$AVD.avd/config.ini"
    echo "hw.keyboard=yes" >> "$HOME/.android/avd/$AVD.avd/config.ini"
    first_start=1
fi

if ! "$ADB" -s "$SERIAL" get-state >/dev/null 2>&1; then
    echo "Emulator startet ..."
    mkdir -p android/build
    # Ohne Schnappschuss: Aus einem gesicherten Zustand halten die Google-Dienste ihre alte
    # Verbindung fuer offen, und Push-Nachrichten kommen nicht oder erst viel spaeter an.
    nohup "$EMULATOR" -avd "$AVD" -port "${SERIAL#emulator-}" -no-snapshot-load -no-boot-anim -timezone Europe/Berlin >"android/build/$AVD.log" 2>&1 &
fi

# Bauen, waehrend der Emulator hochfaehrt
(cd android && ./gradlew --console=plain -q assembleDebug)

wait_for_boot() {
    for _ in $(seq 1 120); do
        [ "$("$ADB" -s "$SERIAL" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && return
        sleep 1
    done
    echo "Der Emulator ist nicht hochgefahren, Protokoll: android/build/$AVD.log" >&2
    exit 1
}
wait_for_boot
if [ -n "${first_start:-}" ]; then
    echo "Emulator wird auf Deutsch gestellt und einmal neu gestartet ..."
    "$ADB" -s "$SERIAL" root >/dev/null
    "$ADB" -s "$SERIAL" wait-for-device shell setprop persist.sys.locale de-DE
    "$ADB" -s "$SERIAL" reboot
    sleep 3
    wait_for_boot
fi

"$ADB" -s "$SERIAL" install -r android/app/build/outputs/apk/debug/app-debug.apk
"$ADB" -s "$SERIAL" shell am start -n "$APP/de.apothekendienstplan.app.MainActivity" >/dev/null

echo "App laeuft im Emulator. Adresse des Dienstplans in der App: http://10.0.2.2:$PORT"
if ! curl -sf "http://localhost:$PORT/api/health" >/dev/null; then
    echo "Achtung: Der Server laeuft gerade nicht (scripts/lokal-server.sh oder App-Uebersicht)."
fi
