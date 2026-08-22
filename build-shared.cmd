@echo off
setlocal enabledelayedexpansion
cd /d "c:\Users\Ma$e\Desktop\aivis\aivis"
echo === Running shared build ===
npm --workspace shared run build
echo === Build exit code: !ERRORLEVEL! ===
