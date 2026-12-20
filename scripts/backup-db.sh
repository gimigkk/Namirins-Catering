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

mkdir -p "$BACKUP_DIR"

if [[ -n "${DATABASE_URL:-}" ]]; then
  pg_dump --no-owner --no-acl "$DATABASE_URL" | gzip -9 > "$OUT_FILE"
elif [[ -n "${DB_CONTAINER:-}" ]]; then
  docker exec "$DB_CONTAINER" pg_dump --no-owner --no-acl -U "$PG_USER" -d "$PG_DB" | gzip -9 > "$OUT_FILE"
else
  echo "Set DATABASE_URL or DB_CONTAINER before running backup-db.sh" >&2
  exit 1
fi

# Verify non-empty archive before pruning older backups.
gzip -t "$OUT_FILE"
find "$BACKUP_DIR" -name 'namirims-*.sql.gz' -type f -mtime +"$RETENTION_DAYS" -delete
echo "Backup complete: $OUT_FILE ($(du -h "$OUT_FILE" | cut -f1))"
