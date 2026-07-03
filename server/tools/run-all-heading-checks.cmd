@echo off
cd /d C:\Users\Ma$e\Desktop\aivis\aivis
call npm.cmd --prefix server run typecheck
if errorlevel 1 exit /b %ERRORLEVEL%
call npm.cmd --prefix server run build:server
if errorlevel 1 exit /b %ERRORLEVEL%
node server\tools\run-heading-smoke.js
exit /b %ERRORLEVEL%
