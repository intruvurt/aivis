import json
from pathlib import Path

run_dir = Path(r'c:\Users\Ma$e\Desktop\aivis\aivis\testing-agent\runs\20260902-085311')
print("Files:", [f.name for f in run_dir.iterdir()])

# Read report
report = json.loads((run_dir / "report.json").read_text())
scenarios = report.get("scenarios", [])
for s in scenarios:
    print(f"\nScenario: {s['name']}")
    print(f"  Status: {s.get('status')}")
    print(f"  Error: {s.get('error', 'none')}")
    if "console_errors" in s:
        print(f"  Console errors: {s['console_errors']}")
    if "failed_requests" in s:
        print(f"  Failed requests: {s['failed_requests']}")
