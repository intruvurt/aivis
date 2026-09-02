import json
with open(r'c:\Users\Ma$e\Desktop\aivis\aivis\testing-agent\storage_state.json') as f:
    d = json.load(f)
cookies = d.get('cookies', [])
auth = [c['name'] for c in cookies if c['name'] in ('aivis_session','aivis_refresh','cf_clearance','aivis_csrf','aivis_cookie_consent')]
ls = d.get('origins', [{}])[0].get('localStorage', [])
ls_keys = [item['name'] for item in ls] if ls else []
print(f'Auth cookies ({len(auth)}): {auth}')
print(f'localStorage keys ({len(ls_keys)}): {ls_keys}')
for c in cookies:
    if c['name'] == 'aivis_session':
        print(f'aivis_session expires: {c.get("expires", "N/A")}')
    if c['name'] == 'aivis_refresh':
        print(f'aivis_refresh expires: {c.get("expires", "N/A")}')
