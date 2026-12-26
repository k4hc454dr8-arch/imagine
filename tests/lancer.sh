#!/usr/bin/env bash
# Lance tous les tests. Une seule erreur revenue = échec, avec son nom.
# Pour vérifier une autre version du code : SOURCE=/chemin/vers/copie tests/lancer.sh
set -uo pipefail
ICI="$(cd "$(dirname "$0")" && pwd)"; export SOURCE="${SOURCE:-$(dirname "$ICI")}"
T="$(mktemp -d)"; BIN="$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)"; PORT=54329
C=(); [ "$(id -u)" = 0 ] && { chown postgres "$T"; C=(runuser -u postgres --); }
fin() { kill "${PR:-}" 2>/dev/null; "${C[@]}" "$BIN/pg_ctl" -D "$T/pg" -m immediate stop >/dev/null 2>&1; rm -rf "$T"; }; trap fin EXIT
cd "$T"
"${C[@]}" "$BIN/initdb" -D "$T/pg" -U postgres -A trust -E UTF8 --locale=C >/dev/null && "${C[@]}" "$BIN/pg_ctl" -D "$T/pg" -o "-p $PORT -k $T -c listen_addresses=127.0.0.1" -w -l "$T/log" start >/dev/null || { echo "La base d'essai ne démarre pas"; exit 1; }
export TEST_DB="postgres://postgres@127.0.0.1:$PORT/postgres" TEST_SECRET="secret-des-tests-de-plus-de-32-lettres" TEST_REST="http://127.0.0.1:54330"
psql -q -v ON_ERROR_STOP=1 "$TEST_DB" -f "$ICI/base/structure.sql" -f "$ICI/base/voisines.sql" >/dev/null || exit 1
for m in "$SOURCE"/supabase/migrations/*.sql; do [ -e "$m" ] && { psql -q -v ON_ERROR_STOP=1 "$TEST_DB" -1 -f "$m" >/dev/null || { echo "✗ La migration $(basename "$m") ne passe pas"; exit 1; }; }; done
PG="${POSTGREST:-$HOME/.cache/imagine-tests/18.0/postgrest}"
[ -x "$PG" ] || { mkdir -p "$(dirname "$PG")"; curl -sSL https://github.com/PostgREST/postgrest/releases/download/v18.0/postgrest-v18.0-linux-static-x86-64.tar.xz | tar -xJ -C "$(dirname "$PG")"; }
PGRST_DB_URI="${TEST_DB/postgres@/authenticator@}" PGRST_DB_SCHEMAS=public PGRST_DB_EXTRA_SEARCH_PATH=public,extensions PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$TEST_SECRET" PGRST_DB_MAX_ROWS=1000 PGRST_SERVER_PORT=54330 "$PG" >"$T/rest.log" 2>&1 & PR=$!
for _ in $(seq 50); do curl -s -o /dev/null http://127.0.0.1:54330/ && break; sleep .2; done
E=0
echo "=== Serveur et base ==="; "${DENO:-deno}" test -A --no-check --no-lock --node-modules-dir=none "$ICI/serveur.test.ts" || E=1
echo; echo "=== Robot : des centaines de coups au hasard ==="; "${DENO:-deno}" test -A --no-check --no-lock --node-modules-dir=none "$ICI/robot.test.ts" || E=1
echo; echo "=== Écrans ==="; python3 "$ICI/ecrans.py" || E=1
echo; [ $E = 0 ] && echo "✅ Aucune erreur n'est revenue." || echo "❌ Au moins une erreur est revenue : regardez les noms ci-dessus."
exit $E
