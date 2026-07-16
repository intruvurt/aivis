#!/usr/bin/env bash
set -euo pipefail
# Restore a backup into a test database. Requires TEST_RESTORE_DATABASE_URL and a backup file.

BACKUP=${1:-}
if [ -z "$BACKUP" ]; then
  BACKUP_DIR="$(cd "$(dirname "$0")" && pwd)/../backup/files"
  if [ -f "$BACKUP_DIR/latest.txt" ]; then
    BACKUP=$(cat "$BACKUP_DIR/latest.txt")
  fi
fi

if [ -z "$BACKUP" ]; then
  echo "Specify a backup file or ensure server/db/backup/files/latest.txt exists"
  exit 2
fi

if [ -z "${TEST_RESTORE_DATABASE_URL:-}" ]; then
  echo "ERROR: TEST_RESTORE_DATABASE_URL must be set to a disposable test database"
  exit 3
fi

echo "Restoring $BACKUP into test DB: $TEST_RESTORE_DATABASE_URL"
pg_restore --clean --no-owner --dbname="$TEST_RESTORE_DATABASE_URL" "$BACKUP"
if [ $? -ne 0 ]; then
  echo "pg_restore failed"
  exit 4
fi

echo "Restore into test DB completed successfully"
exit 0
