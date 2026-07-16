#!/usr/bin/env bash
set -euo pipefail
# Verify a pg_dump custom-format backup by listing its contents with pg_restore --list

FILE=${1:-}
BACKUP_DIR="$(cd "$(dirname "$0")" && pwd)/files"
if [ -z "$FILE" ]; then
  if [ -f "$BACKUP_DIR/latest.txt" ]; then
    FILE=$(cat "$BACKUP_DIR/latest.txt")
  else
    echo "No backup file specified and no latest.txt found in $BACKUP_DIR"
    exit 2
  fi
fi

if [ ! -f "$FILE" ]; then
  echo "Backup file not found: $FILE"
  exit 3
fi

echo "Verifying backup: $FILE"
pg_restore --list "$FILE" >/dev/null
if [ $? -ne 0 ]; then
  echo "pg_restore reported errors listing $FILE"
  exit 4
fi

echo "Backup verification: OK"
exit 0
