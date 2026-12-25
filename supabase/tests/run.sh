#!/usr/bin/env bash
# Runs the SQL test suite against a throwaway Postgres.
# Uses $DATABASE_URL when set (CI service container); otherwise starts a
# temporary local cluster with the Postgres binaries on PATH or in
# /usr/lib/postgresql/*/bin.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"

if [[ -z "${DATABASE_URL:-}" ]]; then
  BIN="$(dirname "$(command -v pg_ctl 2>/dev/null || ls -d /usr/lib/postgresql/*/bin/pg_ctl | tail -1)")"
  TMP="$(mktemp -d)"
  PORT=$((20000 + RANDOM % 10000))
  RUNAS=()
  if [[ "$(id -u)" == "0" ]]; then
    id pgtest >/dev/null 2>&1 || useradd -M pgtest
    chown -R pgtest "$TMP"
    RUNAS=(runuser -u pgtest --)
  fi
  "${RUNAS[@]}" "$BIN/initdb" -D "$TMP/data" -U postgres -A trust >/dev/null
  "${RUNAS[@]}" "$BIN/pg_ctl" -D "$TMP/data" -o "-p $PORT -k $TMP -c listen_addresses=''" -l "$TMP/log" -w start >/dev/null
  trap '"${RUNAS[@]}" "$BIN/pg_ctl" -D "$TMP/data" -m immediate stop >/dev/null; rm -rf "$TMP"' EXIT
  export DATABASE_URL="postgresql://postgres@/postgres?host=$TMP&port=$PORT"
fi

export PGOPTIONS="-c client_min_messages=warning"
PSQL=(psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -X)
"${PSQL[@]}" -f "$HERE/stub_supabase.sql" >/dev/null
# TaskMind's schema, as the shared project has it
for f in "$HERE"/taskmind/schema.sql "$HERE"/taskmind/schema_v{2,3,4,5,6,7}.sql; do "${PSQL[@]}" -f "$f" >/dev/null; done
# Our migrations, twice, to prove they are safe to re-run
for pass in 1 2; do
  for f in "$ROOT"/supabase/migrations/*.sql; do "${PSQL[@]}" -f "$f" >/dev/null; done
done
# TaskMind's own copy of the field-by-field merge, over ours: the two must agree
for f in "$HERE"/taskmind/schema_v{9,10}.sql; do "${PSQL[@]}" -f "$f" >/dev/null; done
"${PSQL[@]}" -c "grant select, insert, update, delete on all tables in schema public to authenticated; grant usage, select on all sequences in schema public to authenticated;" >/dev/null

fail=0
for t in "$HERE"/test_*.sql; do
  if "${PSQL[@]}" -f "$t" >"$HERE/.last.log" 2>&1; then
    echo "ok   $(basename "$t")"
  else
    echo "FAIL $(basename "$t")"; cat "$HERE/.last.log"; fail=1
  fi
done
rm -f "$HERE/.last.log"
exit $fail
