@echo off
setlocal enabledelayedexpansion
set "SCRIPT_DIR=%~dp0"
set "SCRIPT_DIR=%SCRIPT_DIR:~0,-1%"
set "PYTHON=%SCRIPT_DIR%\..\.venv-ocr314\Scripts\python.exe"
set "AGENT=%SCRIPT_DIR%\aivis_testing_agent.py"
set "STORAGE=%SCRIPT_DIR%\storage_state.json"

if not exist "%PYTHON%" (
    echo ERROR: Python not found at "%PYTHON%"
    exit /b 1
)
if not exist "%AGENT%" (
    echo ERROR: Agent script not found at "%AGENT%"
    exit /b 1
)

set AIVIS_STORAGE_STATE=%STORAGE%
set AIVIS_BASE_URL=https://aivis.biz

echo [run_det2] Starting deterministic suite...
echo [run_det2] Python: %PYTHON%
echo [run_det2] Agent: %AGENT%
echo [run_det2] Storage: %AIVIS_STORAGE_STATE%

"%PYTHON%" -u "%AGENT%" --mode deterministic
