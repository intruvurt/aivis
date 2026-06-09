"""Run the AiVIS Cite Ledger Deep Analysis Engine.

Usage:
    python -m python.run            # From workspace root (dev)
    cd python && uvicorn app:app    # Direct uvicorn (dev)
    WORKER=api docker run ...       # Railway / production (Dockerfile CMD handles this)

Host binding:
    Development  : 127.0.0.1 (default)
    Production   : 0.0.0.0 (required for Railway — set PYTHON_ENV=production or PYTHON_HOST=0.0.0.0)
"""

import os
import uvicorn

if __name__ == "__main__":
    is_production = os.getenv("PYTHON_ENV") == "production"
    # Railway injects PORT; fall back to PYTHON_PORT, then 3002
    port = int(os.getenv("PORT", os.getenv("PYTHON_PORT", "3002")))
    # Must bind 0.0.0.0 in production so Railway's proxy can reach the container
    host = os.getenv("PYTHON_HOST", "0.0.0.0" if is_production else "127.0.0.1")
    reload = not is_production

    uvicorn.run(
        "python.app:app",
        host=host,
        port=port,
        reload=reload,
        log_level="info",
    )

