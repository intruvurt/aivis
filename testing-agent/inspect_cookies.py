import json
from pathlib import Path

# Read the HAR from the run
run_dir = Path('runs/20260902-095634')

# Check the diagnostic JSON for auth state
diag_json = run_dir / 'auth_state_diagnostic.json'
if diag_json.exists():
    with open(diag_json) as f:
        d = json.load(f)
    print('=== DIAGNOSTIC JSON ===')
    print(json.dumps(d, indent=2))
else:
    print('No diagnostic JSON found')
    # Check the HTML for clues
    html_path = run_dir / 'auth_state_diagnostic.html'
    if html_path.exists():
        with open(html_path) as f:
            html = f.read()
        print(f'HTML size: {len(html)} bytes')
        # Look for CF challenge indicators
        if 'cf-' in html.lower() or 'cloudflare' in html.lower():
            print('CLOUDFLARE CHALLENGE DETECTED in HTML')
        # Check the page title
        import re
        title = re.search(r'<title>(.*?)</title>', html)
        print(f'Page title: {title.group(1) if title else "NONE"}')
