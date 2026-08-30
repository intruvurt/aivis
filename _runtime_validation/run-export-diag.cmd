@echo off
setlocal
node "%~dp0verify-export-queue.mjs"
node "%~dp0parse-check.mjs"
endlocal
