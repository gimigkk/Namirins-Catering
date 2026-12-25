#!/usr/bin/env bash
# Disaster-recovery drill: seed -> scripts/backup-db.sh -> restore into an empty database -> prove nothing was lost.
# Needs DATABASE_URL (disposable PostgreSQL 16 server, CREATEDB), PostgreSQL client tools and node. Never touches /var/backups.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
: "${DATABASE_URL:?Set DATABASE_URL to a disposable PostgreSQL 16 server}"
[[ $(psql -d "$DATABASE_URL" -XAtc 'SHOW server_version') == 16.* ]] || { echo 'PostgreSQL 16 is required' >&2; exit 1; }
export PGCLIENTENCODING=UTF8
work=$(mktemp -d)
suffix=$RANDOM$RANDOM
source_db=nt_dr_src_$suffix
target_db=nt_dr_dst_$suffix
source_url=${DATABASE_URL%/*}/$source_db
target_url=${DATABASE_URL%/*}/$target_db
server=
cleanup() {
  [[ -z $server ]] || kill "$server" 2>/dev/null || true
  psql -d "$DATABASE_URL" -Xqc "DROP DATABASE IF EXISTS $source_db WITH (FORCE)" -c "DROP DATABASE IF EXISTS $target_db WITH (FORCE)" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
checks=0
pass() { checks=$((checks + 1)); echo "PASS $1"; }
fail() { echo "FAIL $1" >&2; exit 1; }
same() { if [[ $2 == "$3" ]]; then pass "$1"; else diff <(echo "$2") <(echo "$3") >&2 || true; fail "$1"; fi; }
sql() { psql -d "$1" -XAtq -v ON_ERROR_STOP=1 -c "$2" | tr -d '\r'; }
now_ms() { node -p 'Date.now()'; }
archives() { find "$1" -name 'namirims-*' -type f | wc -l | tr -d ' '; }
backup() { BACKUP_DIR=$1 DATABASE_URL=$2 bash "$root/scripts/backup-db.sh"; }

echo "== Seed"
psql -d "$DATABASE_URL" -Xqc "CREATE DATABASE $source_db" -c "CREATE DATABASE $target_db"
(cd "$root/fs/backend" && DATABASE_URL=$source_url node src/db/ensure-schema.js)
psql -d "$source_url" -Xq -v ON_ERROR_STOP=1 -f "$root/tests/dr/seed.sql" >/dev/null
# One statement covers every table that exists, so a new table can never be forgotten here.
snapshot=$(sql "$source_url" "SELECT string_agg(format(
  'SELECT %L, count(*), md5(string_agg(t::text, E''\\n'' ORDER BY t::text COLLATE \"C\")) FROM %I t', tablename, tablename), ' UNION ALL ' ORDER BY tablename)
  FROM pg_tables WHERE schemaname='public'")
source_rows=$(sql "$source_url" "$snapshot")
if empty=$(grep '|0|' <<< "$source_rows"); then fail "seed.sql leaves these tables empty, extend it: $empty"; fi
pass "all $(wc -l <<< "$source_rows" | tr -d ' ') tables contain data"

echo "== Backup"
mkdir "$work/backups"
touch -d '15 days ago' "$work/backups/namirims-old.sql.gz" "$work/backups/unrelated.txt"
touch -d '13 days ago' "$work/backups/namirims-recent.sql.gz"
touch -d '2 days ago' "$work/backups/namirims-crashed.sql.gz.partial"
touch "$work/backups/namirims-running.sql.gz.partial"
started=$(now_ms)
backup "$work/backups" "$source_url"
backup_ms=$(($(now_ms) - started))
archive=$(find "$work/backups" -name 'namirims-2*.sql.gz' -type f)
[[ -s $archive ]] && gzip -t "$archive" || fail 'archive is missing, empty or corrupt'
pass 'archive exists and passes gzip -t'
[[ ! -e $work/backups/namirims-old.sql.gz ]] || fail 'the 15-day-old archive was kept'
[[ -e $work/backups/namirims-recent.sql.gz && -e $work/backups/unrelated.txt ]] || fail 'retention deleted a file it must keep'
pass 'retention removes only backups older than 14 days'
[[ ! -e $work/backups/namirims-crashed.sql.gz.partial ]] || fail 'the leftover of a crashed dump stays on the disk forever'
[[ -e $work/backups/namirims-running.sql.gz.partial ]] || fail 'the dump of another running backup was deleted'
pass 'only the leftover of a crashed dump is removed'
if [[ $(uname -s) == Linux ]]; then
  same 'archive is readable by its owner only (0600)' 600 "$(stat -c %a "$archive")"
else
  echo "NOT CHECKED file mode 0600: $(uname -s) does not enforce POSIX modes"
fi
[[ -x $root/scripts/backup-db.sh ]] || fail 'backup-db.sh is not executable, so the documented cron line cannot run it'
pass 'backup-db.sh is executable'

echo "== Failed backups must keep older archives and never look complete"
mkdir "$work/bin"
for mode in dies-midway empty-output; do
  dir=$work/$mode
  mkdir "$dir"
  touch -d '60 days ago' "$dir/namirims-only-good-copy.sql.gz"
  if [[ $mode == dies-midway ]]; then body='echo "CREATE TABLE users (id int);"; exit 1'; else body='exit 0'; fi
  printf '#!/usr/bin/env bash\n%s\n' "$body" > "$work/bin/pg_dump"
  chmod +x "$work/bin/pg_dump"
  if PATH="$work/bin:$PATH" backup "$dir" "$source_url" >/dev/null 2>&1; then fail "$mode: reported success"; fi
  [[ -e $dir/namirims-only-good-copy.sql.gz && $(archives "$dir") == 1 ]] || fail "$mode: lost the good copy or left a partial archive"
  pass "$mode: non-zero exit, good copy kept, no partial archive"
done

echo "== Restore"
started=$(now_ms)
gzip -cd "$archive" | psql -d "$target_url" -Xq -v ON_ERROR_STOP=1 >/dev/null
restore_ms=$(($(now_ms) - started))
same 'every table has identical rows' "$source_rows" "$(sql "$target_url" "$snapshot")"
# PostgreSQL reprints IN (...) lists with different casts and brackets after a restore; ignore only those.
definitions="SELECT conrelid::regclass || ' ' || conname || ' ' || regexp_replace(pg_get_constraintdef(oid), '::(text|character varying)(\\[\\])?|[][()]', '', 'g') FROM pg_constraint WHERE connamespace='public'::regnamespace
  UNION ALL SELECT regexp_replace(indexdef, '::(text|character varying)(\\[\\])?|[][()]', '', 'g') FROM pg_indexes WHERE schemaname='public'
  UNION ALL SELECT table_name || '.' || column_name || ' ' || data_type || ' ' || is_nullable || ' ' || coalesce(column_default,'') FROM information_schema.columns WHERE table_schema='public' ORDER BY 1"
same 'identical columns, constraints and indexes' "$(sql "$source_url" "$definitions")" "$(sql "$target_url" "$definitions")"
same 'identical sequence positions' "$(sql "$source_url" 'SELECT sequencename, last_value FROM pg_sequences ORDER BY 1')" "$(sql "$target_url" 'SELECT sequencename, last_value FROM pg_sequences ORDER BY 1')"
collisions=$(sql "$target_url" "SELECT string_agg(name, ' ') FROM (
  SELECT 'catering_deliveries' AS name, nextval(pg_get_serial_sequence('catering_deliveries','id')) <= max(id) AS bad FROM catering_deliveries
  UNION ALL SELECT 'chat_messages', nextval(pg_get_serial_sequence('chat_messages','id')) <= max(id) FROM chat_messages
  UNION ALL SELECT 'outbox_messages', nextval(pg_get_serial_sequence('outbox_messages','id')) <= max(id) FROM outbox_messages
  UNION ALL SELECT 'ai_decision_logs', nextval(pg_get_serial_sequence('ai_decision_logs','id')) <= max(id) FROM ai_decision_logs
  UNION ALL SELECT 'phone_otps', nextval(pg_get_serial_sequence('phone_otps','id')) <= max(id) FROM phone_otps) s WHERE bad")
same 'new rows get fresh ids in every sequence table' '' "$collisions"
slot="INSERT INTO catering_deliveries(subscription_id,customer_id,delivery_date,session,status) SELECT subscription_id,customer_id,delivery_date,session,'SCHEDULED' FROM catering_deliveries WHERE status="
if sql "$target_url" "$slot'SKIPPED' LIMIT 1" 2>/dev/null; then fail 'a duplicate active meal slot was accepted after restore'; fi
pass 'the active-slot index still rejects duplicates after restore'

echo "== Serve the restored database"
started=$(now_ms)
(cd "$root/fs/backend" && DATABASE_URL=$target_url node src/db/ensure-schema.js) | grep -q 'up to date' || fail 'the restored schema is not recognised as current'
port=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
(cd "$root/fs/backend" && DATABASE_URL=$target_url PORT=$port NODE_ENV=production JWT_SECRET=dr-drill-secret-with-32-characters INTERNAL_API_KEY=dr AE_API_URL=http://127.0.0.1:9 exec node src/server.js) > "$work/server.log" 2>&1 &
server=$!
curl -q -fsS --retry 40 --retry-delay 1 --retry-all-errors --max-time 60 "http://127.0.0.1:$port/api/v1/health" 2>/dev/null | grep -q '"ok"' || { cat "$work/server.log" >&2; fail 'the API is not healthy on the restored database'; }
rto_ms=$((restore_ms + $(now_ms) - started))
curl -q -fsS "http://127.0.0.1:$port/api/v1/packages" | grep -q DR_HEMAT || fail 'the API does not serve the restored packages'
pass 'the API is healthy and serves restored data'

printf 'RESULT %s checks passed | backup %s ms | archive %s bytes | restore to healthy API %s ms\n' "$checks" "$backup_ms" "$(wc -c < "$archive" | tr -d ' ')" "$rto_ms"
