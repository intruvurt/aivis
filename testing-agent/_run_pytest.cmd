@echo off
set "AIVIS_STORAGE_STATE=C:\Users\Ma$e\Desktop\aivis\aivis\testing-agent\storage_state.json"
set "AIVIS_BASE_URL=https://aivis.biz"
"C:\Users\Ma$e\Desktop\aivis\aivis\.venv-ocr314\Scripts\python.exe" "C:\Users\Ma$e\Desktop\aivis\aivis\testing-agent\aivis_testing_agent.py" --mode deterministic
