@echo off
cd /d "c:\Users\Ma$e\Desktop\aivis\aivis"
echo Running npm ci --include=optional from: %CD%
npm ci --include=optional
echo Exit code: %ERRORLEVEL%
