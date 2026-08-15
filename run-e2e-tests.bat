@echo off
set INDEXNOW_KEY=e31a4b8c5d2f6709a0c3b7e8f9d1a4b5
set NODE_ENV=production
set FRONTEND_URL=https://aivis.biz
set DATABASE_URL=postgresql://aivis_user:aivis_password@localhost:5432/aivis_db
set SESSION_SECRET=22e8294836afbf874b0e384d3e2d8f398ae68cb40a2b8cd77717fa6bd28a231103c7475b758553151436093475f250be5469c35cde2ddeb86499d7e73039b026
set JWT_SECRET=Zf369a420fb4855538e5e74630Rc_9c52128cff7eb0854bb16f14Yc04a85a4b89fabfd77efa6d5ee31e390fc874199b26278e8173pa8537893e1b6f5a5c63b1c6

echo Starting server...
node server/startup/entry.mjs

if %errorlevel% neq 0 (
    echo Server failed to start
    exit /b 1
)

echo Server started successfully

echo Running E2E tests...
python testing-agent/aivis_testing_agent.py --mode deterministic --test-url https://example.com

if %errorlevel% neq 0 (
    echo E2E tests failed
    exit /b 1
)

echo All tests passed