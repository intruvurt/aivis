import re
with open('runs/20260902-095634/auth_state_diagnostic.html', 'r', encoding='utf-8') as f:
    html = f.read()

# Extract what's inside #root div
root_match = re.search(r'id="root"[^>]*>(.*?)</div>\s*<div', html, re.DOTALL)
if root_match:
    print('ROOT INNER HTML (first 500 chars):')
    print(repr(root_match.group(1)[:500]))
else:
    print('Could not find root div pattern')
    idx = html.find('id="root"')
    if idx >= 0:
        print('Around root:', repr(html[idx:idx+400]))

# Check for specific page identifiers
print()
print('=== Page identification ===')
for marker in ['url-input', 'paste-url', 'urlInput', 'scan-form', 'app-scan', 'analyze-page', 'app-layout', 'app-shell']:
    if marker in html.lower():
        print(f'  Found: {marker}')
    else:
        print(f'  NOT found: {marker}')

# Check URL in the page (via history API state)
url_patterns = re.findall(r'window\.location[^;]*', html)
print()
print('URL references:', url_patterns[:5])

# Check if there's a redirect happening
print()
print('=== meta refresh / redirect ===')
redirects = re.findall(r'<meta[^>]*refresh[^>]*>', html, re.IGNORECASE)
print('Meta refresh:', redirects[:3])
