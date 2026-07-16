#!/usr/bin/env bash
set -euo pipefail

if [ -z "${DATABASE_URL:-}" ]; then
  echo "DATABASE_URL required" >&2
  exit 1
fi

BACKUP_DIR="$(cd "$(dirname "$0")" && pwd)/../backups"
mkdir -p "$BACKUP_DIR"

TS=$(date -u +"%Y-%m-%d_%H%M")
FNAME="aivis_${TS}.dump"
OUT="$BACKUP_DIR/$FNAME"

echo
echo "Creating backup:"
echo "$OUT"

# Use pg_dump with connection string
if ! pg_dump --format=custom --file="$OUT" --dbname="$DATABASE_URL"; then
  echo "Backup failed" >&2
  exit 2
fi

echo
echo "Backup complete"
echo "$OUT"

# Generate checksum (sha256) and size
CHECKSUM_FILE="$OUT.sha256"
if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "$OUT" > "$CHECKSUM_FILE"
elif command -v shasum >/dev/null 2>&1; then
  shasum -a 256 "$OUT" > "$CHECKSUM_FILE"
else
  echo "Warning: no sha256 utility found; checksum not generated" >&2
fi

SIZE_BYTES=$(stat -c%s "$OUT" 2>/dev/null || stat -f%z "$OUT" 2>/dev/null || echo "0")

# Prefer service-layer logging: call Node recorder if available
RECORDER="$(cd "$(dirname "$0")/../../" && pwd)/scripts/record-backup-audit.cjs"
if command -v node >/dev/null 2>&1 && [ -f "$RECORDER" ] && [ -n "${DATABASE_URL:-}" ]; then
  CHECKSUM_VAL=$(cut -d' ' -f1 "$CHECKSUM_FILE" 2>/dev/null || echo "")
  echo "Recording audit via Node service..."
  node "$RECORDER" manual "$OUT" "$CHECKSUM_VAL" "$SIZE_BYTES" verified || echo "Warning: recorder failed (non-fatal)"
else
  echo "Recorder not available or DATABASE_URL missing; skipping service record"
fi
