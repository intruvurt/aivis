@echo off
cd /d "%~dp0server"
call node node_modules\typescript\bin\tsc -p tsconfig.build.json --noEmit > "%~dp0srvbuild.txt" 2>&1
echo EXIT=%ERRORLEVEL% >> "%~dp0srvbuild.txt"
