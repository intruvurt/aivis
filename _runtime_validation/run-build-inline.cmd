@echo off
setlocal
node "%~dp0build-server-inline.mjs" 1>"%~dp0build-stdout.txt" 2>"%~dp0build-stderr.txt"
endlocal
