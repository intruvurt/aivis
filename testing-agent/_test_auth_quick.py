"""Quick test of auth_precondition scenario only"""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))

from aivis_testing_agent import BrowserSession
from scenarios import scenario_auth_precondition

os.environ["AIVIS_BASE_URL"] = "https://aivis.biz"

session = BrowserSession(base_url="https://aivis.biz", headed=False).start()
try:
    result = scenario_auth_precondition(session, "https://example.com")
    print("RESULT:", result)
finally:
    session.stop()
