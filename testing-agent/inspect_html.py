import re
with open('runs/20260902-095634/auth_state_diagnostic.html', 'r', encoding='utf-8') as f:
    html = f.read()
# Script tags
scripts = re.findall(r'<script[^>]*>', html)
print('=== SCRIPT TAGS ===')
for s in scripts[:20]:
    print(s)
# All div ids
divs = re.findall(r'id="[^"]+"', html)
print('=== DIV IDs ===')
print(divs[:30])
# Root div
root = re.search(r'<div[^>]+id="root"[^>]*>', html)
print('=== ROOT DIV ===')
print(root.group(0) if root else 'NOT FOUND')
# Show the root div's content
root_content = re.search(r'<div[^>]+id="root"[^>]*>(.*?)</div>', html, re.DOTALL)
if root_content:
    print('ROOT CONTENT:', repr(root_content.group(1)[:500]))
else:
    # Try finding it without closing tag
    idx = html.find('id="root"')
    if idx >= 0:
        print('ROOT AREA:', repr(html[idx:idx+300]))
    else:
        print('ROOT NOT FOUND AT ALL')
# Check if React/Vite are referenced
print('VITE IN HTML:', 'vite' in html.lower())
print('REACT IN HTML:', 'react' in html.lower())
print('SCRIPT SRCs:')
srcs = re.findall(r'src="([^"]+)"', html)
for s in srcs:
    print(' ', s)
