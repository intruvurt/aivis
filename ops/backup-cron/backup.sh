#!/usr/bin/env bash
# Dump the production database, verify the dump reads back, upload it to an
# S3-compatible bucket (Railway bucket S33S_store), then delete dumps older
# than BACKUP_RETENTION_DAYS. Exits non-zero on any failure so the Railway
# cron run shows as failed instead of silently producing nothing.
#
# Required env:
#   BACKUP_DATABASE_URL   direct Postgres URL (not PgBouncer)
#   BACKUP_S3_BUCKET      bucket name
#   BACKUP_S3_ENDPOINT    S3 endpoint URL
#   AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_DEFAULT_REGION
# Optional:
#   BACKUP_PREFIX (default "postgres/"), BACKUP_RETENTION_DAYS (default 14)
set -euo pipefail

: "${BACKUP_DATABASE_URL:?BACKUP_DATABASE_URL is required}"
: "${BACKUP_S3_BUCKET:?BACKUP_S3_BUCKET is required}"
: "${BACKUP_S3_ENDPOINT:?BACKUP_S3_ENDPOINT is required}"
PREFIX="${BACKUP_PREFIX:-postgres/}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"

TS=$(date -u +"%Y-%m-%dT%H%MZ")
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
FILE="aivis_${TS}.dump"
OUT="$WORK/$FILE"

echo "[backup] dumping database ($TS)"
START=$(date +%s)
pg_dump --format=custom --no-owner --no-privileges --file="$OUT" --dbname="$BACKUP_DATABASE_URL"

# Read the archive back: a truncated or corrupt dump fails here, not at restore time.
TABLES=$(pg_restore --list "$OUT" | grep -c " TABLE DATA " || true)
if [ "$TABLES" -lt 1 ]; then
  echo "[backup] FAILED: dump lists no table data" >&2
  exit 3
fi
SIZE=$(stat -c%s "$OUT")
sha256sum "$OUT" | sed "s#  .*#  $FILE#" > "$OUT.sha256"
echo "[backup] dump ok: ${SIZE} bytes, ${TABLES} tables, $(( $(date +%s) - START ))s"

S3="aws s3 --endpoint-url $BACKUP_S3_ENDPOINT"
$S3 cp --only-show-errors "$OUT" "s3://$BACKUP_S3_BUCKET/$PREFIX$FILE"
$S3 cp --only-show-errors "$OUT.sha256" "s3://$BACKUP_S3_BUCKET/$PREFIX$FILE.sha256"
echo "[backup] uploaded s3://$BACKUP_S3_BUCKET/$PREFIX$FILE"

# Retention: delete objects under the prefix older than RETENTION_DAYS.
CUTOFF=$(date -u -d "-${RETENTION_DAYS} days" +%Y-%m-%d)
$S3 ls "s3://$BACKUP_S3_BUCKET/$PREFIX" | while read -r day _time _size key; do
  [ -n "${key:-}" ] || continue
  if [[ "$day" < "$CUTOFF" ]]; then
    $S3 rm --only-show-errors "s3://$BACKUP_S3_BUCKET/$PREFIX$key"
    echo "[backup] pruned $key"
  fi
done
echo "[backup] done"
