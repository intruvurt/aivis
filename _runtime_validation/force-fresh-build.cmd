@echo off
setlocal
set HERE=%~dp0
set REPO_ROOT=%HERE%..
set SERVER_DIR=%REPO_ROOT%\server
set NODE_PATH=C:\Program Files\nodejs

rem ── Force a fresh build: wipe all build artifacts and the dist/ tree ─────
rem before re-running the production build. This invalidates any local or
rem buildkit cache that might be holding stale source.
echo Wiping build artifacts...
if exist "%SERVER_DIR%\dist" rmdir /S /Q "%SERVER_DIR%\dist"
if exist "%SERVER_DIR%\.tsbuildinfo" del /F /Q "%SERVER_DIR%\.tsbuildinfo"
if exist "%SERVER_DIR%\tsconfig.build.tsbuildinfo" del /F /Q "%SERVER_DIR%\tsconfig.build.tsbuildinfo"
if exist "%SERVER_DIR%\tsconfig.tsbuildinfo" del /F /Q "%SERVER_DIR%\tsconfig.tsbuildinfo"
if exist "%REPO_ROOT%\.tsbuildinfo" del /F /Q "%REPO_ROOT%\.tsbuildinfo"

rem ── Confirm the exportQueueWorker.ts source on disk is the FIXED version ──
echo.
echo === Verifying exportQueueWorker.ts source ===
"%NODE_PATH%\node.exe" "%HERE%verify-export-queue.mjs"
type "%HERE%export-queue-line-check.txt" | findstr /B "565: 587: 565: 587: "
if errorlevel 1 (
  echo WARNING: source line numbers do not match expected fix shape
)
echo.

rem ── Run the production build from a clean slate ─────────────────────────
echo === Running: npm --prefix server run build:server ===
cd /D "%SERVER_DIR%"
"%NODE_PATH%\node.exe" "%REPO_ROOT%\node_modules\npm\bin\npm-cli.js" --prefix "%SERVER_DIR%" run build:server 1>"%HERE%fresh-build-stdout.txt" 2>"%HERE%fresh-build-stderr.txt"
echo BUILD_EXITCODE=%ERRORLEVEL% > "%HERE%fresh-build-status.txt"
endlocal
