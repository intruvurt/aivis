#!/bin/sh
set -e

echo "[entrypoint] Starting python-citation-service with PORT=${PORT:-8000}" >&2

if [ -z "${PORT}" ]; then
  export PORT=8000
fi

# Run uvicorn to serve the FastAPI app; logs go to stdout
exec uvicorn python.app:app --host 0.0.0.0 --port "$PORT" --log-level info
