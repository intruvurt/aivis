#!/usr/bin/env bash
set -euo pipefail
# Create a timestamped PostgreSQL custom-format backup using pg_dump

BACKUP_DIR="$(cd "$(dirname "$0")" && pwd)/files"
mkdir -p "$BACKUP_DIR"

: "Ensure DATABASE_URL is set"
if [ -z "${DATABASE_URL:-}" ]; then
  echo "ERROR: DATABASE_URL must be set (postgres://user:pass@host:port/db)"
  exit 2
fi

TIMESTAMP=$(date +%Y%m%dT%H%M%S%z)
FILENAME="aivis-backup-${TIMESTAMP}.dump"
OUTPATH="$BACKUP_DIR/$FILENAME"

echo "Creating backup to $OUTPATH"
pg_dump -Fc "$DATABASE_URL" -f "$OUTPATH"
if [ $? -ne 0 ]; then
  echo "pg_dump failed"
  exit 3
fi

echo "Backup created: $OUTPATH"
echo "$OUTPATH" > "$BACKUP_DIR/latest.txt"
exit 0
