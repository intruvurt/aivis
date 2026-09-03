@echo off
set AIVIS_STORAGE_STATE=%~dp0storage_state.json
set AIVIS_BASE_URL=https://aivis.biz
python "%~dp0aivis_testing_agent.py" --mode deterministic
