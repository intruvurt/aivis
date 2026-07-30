#!/usr/bin/env bash
set -euo pipefail

# Regenerate package-lock.json in a clean Linux Node environment using docker
# Usage: ./tools/regenerate-lockfile-linux.sh

ROOT_DIR=$(cd "$(dirname "$0")/.." && pwd)
echo "Repo root: $ROOT_DIR"

docker run --rm -v "$ROOT_DIR:/workspace" -w /workspace node:22.22.3-bookworm-slim bash -lc '
  set -euo pipefail
  echo "node: $(node --version)"
  echo "npm: $(npm --version)"
  # Ensure a clean install but preserve existing package-lock.json
  rm -rf node_modules
  npm install --include=optional --no-audit --no-fund
  echo "npm install complete"
  git status --porcelain || true
'

echo "Done. If package-lock.json changed, run: git --no-pager diff -- package-lock.json"
