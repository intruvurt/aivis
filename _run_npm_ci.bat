@echo off
cd /d "c:\Users\Ma$e\Desktop\aivis\aivis"
echo Working dir: %CD%
npm ci --include=optional
echo Exit code: %ERRORLEVEL%
