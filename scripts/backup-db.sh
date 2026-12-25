#!/usr/bin/env bash
# Compressed PostgreSQL backup with retention rotation for Namirims Catering.
# Example cron (daily 02:30 WIB on the VPS host):
#   30 2 * * * DB_CONTAINER=namirims-db /opt/namirims/scripts/backup-db.sh
set -euo pipefail
umask 077

BACKUP_DIR="${BACKUP_DIR:-/var/backups/namirims}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
PG_USER="${POSTGRES_USER:-namirims}"
PG_DB="${POSTGRES_DB:-namirims}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/namirims-${STAMP}.sql.gz"
PARTIAL="${OUT_FILE}.partial"

mkdir -p "$BACKUP_DIR"
# An interrupted dump must never look like a finished backup.
trap 'rm -f "$PARTIAL"' EXIT

if [[ -n "${DATABASE_URL:-}" ]]; then
  pg_dump --no-owner --no-acl "$DATABASE_URL" | gzip -9 > "$PARTIAL"
elif [[ -n "${DB_CONTAINER:-}" ]]; then
  docker exec "$DB_CONTAINER" pg_dump --no-owner --no-acl -U "$PG_USER" -d "$PG_DB" | gzip -9 > "$PARTIAL"
else
  echo "Set DATABASE_URL or DB_CONTAINER before running backup-db.sh" >&2
  exit 1
fi

# pg_dump writes this trailer only after the last object. Check it before pruning older backups.
if ! gzip -cd "$PARTIAL" | tail -n 10 | grep -q 'PostgreSQL database dump complete'; then
  echo "Backup is empty or truncated; older backups were kept." >&2
  exit 1
fi
mv "$PARTIAL" "$OUT_FILE"
find "$BACKUP_DIR" -name 'namirims-*.sql.gz' -type f -mtime +"$RETENTION_DAYS" -delete
# Left behind when the server lost power or memory during a dump. Never touches one that is still running.
find "$BACKUP_DIR" -name 'namirims-*.sql.gz.partial' -type f -mtime +0 -delete
echo "Backup complete: $OUT_FILE ($(du -h "$OUT_FILE" | cut -f1))"
