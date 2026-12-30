#!/usr/bin/env bash
# Starter en lokal database + PostgREST, der svarer til Supabase (uden Realtime), på port 54321.
set -euo pipefail
cd "$(dirname "$0")/.."
docker rm -f sound-db sound-api >/dev/null 2>&1 || true
docker run -d --name sound-db -e POSTGRES_PASSWORD=postgres -p 54329:5432 "${PG_IMAGE:-postgres:17}" >/dev/null
export PGPASSWORD=postgres
P="psql -h 127.0.0.1 -p 54329 -U postgres -qAt -v ON_ERROR_STOP=1"
until $P -c 'select 1' >/dev/null 2>&1; do sleep 0.5; done; sleep 1
until $P -c 'select 1' >/dev/null 2>&1; do sleep 0.5; done
$P -c "create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
 create role authenticator login noinherit password 'postgres'; grant anon, authenticated to authenticator;"
for f in supabase/migrations/*.sql; do $P --single-transaction -f "$f" >/dev/null; done
$P -c "update quiz.admin_account set setup_code_hash = quiz.hash('lokal-opsaetning')"
docker run -d --name sound-api --network host \
  -e PGRST_DB_URI=postgres://authenticator:postgres@127.0.0.1:54329/postgres -e PGRST_DB_SCHEMAS=public \
  -e PGRST_DB_ANON_ROLE=anon -e PGRST_SERVER_PORT=54321 -e PGRST_DB_POOL=20 postgrest/postgrest:v12.2.12 >/dev/null
until curl -sf http://127.0.0.1:54321/ >/dev/null; do sleep 0.3; done
echo klar
