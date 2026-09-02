import json, sys, os
from pathlib import Path

run_dir = Path('runs/20260902-095634')
har_path = run_dir / 'browser.har'
if not har_path.exists():
    print(f"HAR not found: {har_path}")
    sys.exit(1)

with open(har_path, 'r', encoding='utf-8') as f:
    har = json.load(f)

entries = har.get('log', {}).get('entries', [])
print(f"Total HAR entries: {len(entries)}")

# Find entries related to /app/scan
scan_entries = [e for e in entries if '/app/scan' in e.get('request', {}).get('url', '')]
print(f"\n=== /app/scan entries ({len(scan_entries)}) ===")
for e in scan_entries[:5]:
    req = e.get('request', {})
    resp = e.get('response', {})
    print(f"  {req.get('method')} {req.get('url')[:100]}")
    print(f"    status: {resp.get('status')}")
    print(f"    redirect: {resp.get('redirectURL', 'none')}")

# Find entries related to the SPA assets (JS bundles)
asset_entries = [e for e in entries if '.js' in e.get('request', {}).get('url', '')]
print(f"\n=== JS bundle entries ({len(asset_entries)}) ===")
for e in asset_entries[:5]:
    req = e.get('request', {})
    resp = e.get('response', {})
    print(f"  {req.get('method')} {req.get('url')[:100]}")
    print(f"    status: {resp.get('status')}")

# Find any Cloudflare challenges / redirects
cf_entries = [e for e in entries if 'cloudflare' in e.get('request', {}).get('url', '').lower() or 'cf_' in str(e.get('response', {}).get('headers', {}))]
print(f"\n=== Cloudflare entries ({len(cf_entries)}) ===")
for e in cf_entries[:10]:
    req = e.get('request', {})
    resp = e.get('response', {})
    print(f"  {req.get('method')} {req.get('url')[:100]}")
    print(f"    status: {resp.get('status')}")
    if resp.get('redirectURL'):
        print(f"    redirect: {resp.get('redirectURL')}")

# Find the refresh calls
refresh_entries = [e for e in entries if '/api/user/refresh' in e.get('request', {}).get('url', '')]
print(f"\n=== /api/user/refresh entries ({len(refresh_entries)}) ===")
for e in refresh_entries[:10]:
    req = e.get('request', {})
    resp = e.get('response', {})
    print(f"  {req.get('method')} {req.get('url')}")
    print(f"    status: {resp.get('status')}")
    body = resp.get('content', {}).get('text', '')[:200]
    print(f"    body: {body}")

# Find all entries on aivis.biz (not api.aivis.biz)
aivis_entries = [e for e in entries if 'aivis.biz' in e.get('request', {}).get('url', '') and 'api.aivis.biz' not in e.get('request', {}).get('url', '')]
print(f"\n=== aivis.biz entries (non-API) - first 20 ===")
for e in aivis_entries[:20]:
    req = e.get('request', {})
    resp = e.get('response', {})
    print(f"  {req.get('method')} {req.get('url')[:100]}")
    print(f"    status: {resp.get('status')}")
    if resp.get('redirectURL'):
        print(f"    redirect: {resp.get('redirectURL')}")
