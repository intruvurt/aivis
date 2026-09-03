"""
Runner script for AiVIS testing agent
Sets environment and runs the testing agent
"""
import os
import sys
from pathlib import Path

# Set environment variables
desktop = Path(os.path.expanduser("~")) / "Desktop"
storage_state = desktop / "aivis" / "testing-agent" / "storage_state.json"
base_url = "https://aivis.biz"

os.environ["AIVIS_STORAGE_STATE"] = str(storage_state)
os.environ["AIVIS_BASE_URL"] = base_url

print(f"AIVIS_STORAGE_STATE={os.environ['AIVIS_STORAGE_STATE']}")
print(f"AIVIS_BASE_URL={os.environ['AIVIS_BASE_URL']}")

# Add testing-agent to path
agent_dir = desktop / "aivis" / "testing-agent"
sys.path.insert(0, str(agent_dir))

# Import and run the testing agent
from aivis_testing_agent import main
sys.exit(main())
