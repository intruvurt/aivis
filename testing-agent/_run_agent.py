#!/usr/bin/env python3
import os
import sys
import subprocess

# Set environment variables before running
os.environ["AIVIS_STORAGE_STATE"] = r"C:\Users\Ma$e\Desktop\aivis\aivis\testing-agent\storage_state.json"
os.environ["AIVIS_BASE_URL"] = "https://aivis.biz"

# Run the testing agent
python_exe = r"C:\Users\Ma$e\Desktop\aivis\aivis\.venv-ocr314\Scripts\python.exe"
agent_py = r"C:\Users\Ma$e\Desktop\aivis\aivis\testing-agent\aivis_testing_agent.py"

result = subprocess.run(
    [python_exe, agent_py, "--mode", "deterministic"],
    capture_output=False
)
sys.exit(result.returncode)
