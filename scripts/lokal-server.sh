#!/bin/bash
# Startet den Dienstplan auf diesem Rechner: Datenbank in Docker, Server direkt mit Node.
# Beim ersten Mal entstehen .env mit Zufallswerten und die erfundene Beispielapotheke.
set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${PORT:-17114}"
DB_PORT="${DB_PORT:-17115}"

if [ ! -f .env ]; then
    db_password="$(openssl rand -hex 24)"
    demo_password="Demo-$(openssl rand -hex 6)-1a"
    (umask 077; cat > .env <<EOF
# Nur fuer diesen Rechner, automatisch erzeugt. Nie weitergeben oder hochladen.
POSTGRES_PASSWORD="$db_password"
DATABASE_URL="postgresql://dienstplan:$db_password@127.0.0.1:$DB_PORT/dienstplan"
AUTH_SECRET="$(openssl rand -hex 32)"
APP_URL="http://localhost:$PORT"
ALLOW_REGISTRATION="false"
# Passwort aller erfundenen Personen der Beispielapotheke, z. B. ina@example.org
DEMO_PASSWORD="$demo_password"
EOF
    )
fi
set -a
. ./.env
set +a
if [ "${DATABASE_URL#*@127.0.0.1:}" = "$DATABASE_URL" ]; then
    echo "Die vorhandene .env gehoert nicht zum lokalen Betrieb (DATABASE_URL zeigt nicht auf 127.0.0.1)." >&2
    exit 1
fi

if ! docker info >/dev/null 2>&1; then
    echo "Docker laeuft nicht. Bitte zuerst Docker starten (bei Colima: colima start)." >&2
    exit 1
fi
DB_PORT="$DB_PORT" docker compose -f docker-compose.lokal.yml up -d --wait

if [ package-lock.json -nt node_modules/.package-lock.json ]; then npm ci; fi
npx prisma generate >/dev/null
npx prisma migrate deploy

query() { docker exec dienstplan-lokal-db psql -U dienstplan -d dienstplan -Atc "$1"; }
if [ "$(query 'SELECT count(*) FROM organizations')" = 0 ]; then npm run --silent db:seed >/dev/null; fi

# Nur neu bauen, wenn sich seit dem letzten Bau etwas geaendert hat.
if [ ! -f .next/BUILD_ID ] || [ -n "$(find src prisma public workers package-lock.json next.config.ts -newer .next/BUILD_ID -type f -not -path 'src/generated/*' -print -quit)" ]; then
    npm run build
fi

echo "Dienstplan: http://localhost:$PORT"
export NODE_ENV=production BIND_ADDRESS=127.0.0.1 PORT AUTH_URL="http://localhost:$PORT" AUTH_TRUST_HOST=true TZ=Europe/Berlin NEXT_TELEMETRY_DISABLED=1
exec node_modules/.bin/tsx server.ts
