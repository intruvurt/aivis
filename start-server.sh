#!/bin/bash
# Start the server with all required environment variables
export INDEXNOW_KEY="e31a4b8c5d2f6709a0c3b7e8f9d1a4b5"
export NODE_ENV="production"
export FRONTEND_URL="https://aivis.biz"
export DATABASE_URL="postgresql://aivis_user:aivis_password@localhost:5432/aivis_db"
export SESSION_SECRET="22e8294836afbf874b0e384d3e2d8f398ae68cb40a2b8cd77717fa6bd28a231103c7475b758553151436093475f250be5469c35cde2ddeb86499d7e73039b026"
export JWT_SECRET="Zf369a420fb4855538e5e74630Rc_9c52128cff7eb0854bb16f14Yc04a85a4b89fabfd77efa6d5ee31e390fc874199b26278e8173pa8537893e1b6f5a5c63b1c6"

echo "Starting server with environment variables..."
node server/startup/entry.mjs