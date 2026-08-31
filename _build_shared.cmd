@echo off
cd /d "c:\Users\Ma$e\Desktop\aivis\aivis\shared"
echo Building shared package...
call npm run build
echo Exit code: %ERRORLEVEL%
