@echo off
setlocal
set "AGENT_DIR=%~dp0"
cd /d "%AGENT_DIR%"
python -u aivis_testing_agent.py --mode deterministic
