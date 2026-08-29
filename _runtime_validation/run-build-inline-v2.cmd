@echo off
setlocal EnableExtensions EnableDelayedExpansion
rem ── DEPLOY-001 build driver ─────────────────────────────────────────────
rem Avoid %~dp0 expansions (which can mangle on PowerShell/cmd round-trips
rem for paths containing `$e`). Use PUSHD/POPD and explicit absolute paths.
set HERE=%~dp0
rem Strip trailing backslash
set HERE=%HERE:~0,-1%
pushd "%HERE%"
set HERE=%CD%
popd
echo HERE=%HERE% > "%HERE%\build-cwd.txt"
node "%HERE%\build-shared.mjs" 1>"%HERE%\build-stdout.txt" 2>"%HERE%\build-stderr.txt"
endlocal
