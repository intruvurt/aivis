#!/usr/bin/env bash
set -euo pipefail

if [ -z "${1:-}" ]; then
  echo "Usage: $0 <backup-file>" >&2
  exit 2
fi

FILE="$1"

if [ ! -f "$FILE" ]; then
  echo "File not found: $FILE" >&2
  exit 3
fi

if [ ! -s "$FILE" ]; then
  echo "File is empty: $FILE" >&2
  exit 4
fi

echo "Checking pg_restore can inspect the archive..."
if ! pg_restore --list "$FILE" > /dev/null 2>&1; then
  echo "✖ pg_restore cannot inspect archive: $FILE" >&2
  exit 5
else
  echo "✓ pg_restore can inspect archive"
fi

echo "Generating checksum..."
if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "$FILE" > "$FILE.sha256"
  echo "✓ checksum written to $FILE.sha256"
elif command -v shasum >/dev/null 2>&1; then
  shasum -a 256 "$FILE" > "$FILE.sha256"
  echo "✓ checksum written to $FILE.sha256"
else
  echo "✖ No sha256 utility found; skipping checksum generation" >&2
fi

echo "Backup verified. checksum at ${FILE}.sha256"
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
