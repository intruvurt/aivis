@echo off
cd /d "C:\Users\Ma$e\Desktop\aivis\aivis\testing-agent"
set AIVIS_BASE_URL=https://aivis.biz
set AIVIS_STORAGE_STATE=
"C:\Users\Ma$e\Desktop\aivis\aivis\.venv-ocr314\Scripts\python.exe" aivis_testing_agent.py --mode deterministic --base-url https://aivis.biz --test-url https://example.com
