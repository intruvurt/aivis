import re
with open('runs/20260902-095634/auth_state_diagnostic.html', 'r', encoding='utf-8') as f:
    html = f.read()

# Find the exact position of root div and show surrounding HTML
idx = html.find('id="root"')
print('=== Around id="root" (next 2000 chars) ===')
print(repr(html[idx:idx+2000]))
