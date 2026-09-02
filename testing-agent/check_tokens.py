import json, time
path = r"c:\Users\Ma$e\Desktop\aivis\aivis\testing-agent\storage_state.json"
data = json.load(open(path))
for c in data['cookies']:
    if c['name'] in ('aivis_session', 'aivis_refresh'):
        status = 'VALID' if c['expires'] > time.time() else 'EXPIRED'
        print(f"{c['name']}: exp={c['expires']} status={status}")
