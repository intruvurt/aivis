import json, base64, time

path = 'c:/Users/Ma$e/Desktop/aivis/aivis/testing-agent/storage_state.json'
with open(path) as f:
    state = json.load(f)

for c in state.get('cookies', []):
    if c['name'] == 'aivis_session':
        token = c['value']
        parts = token.split('.')
        payload = json.loads(base64.urlsafe_b64decode(parts[1] + '=='))
        now = int(time.time())
        exp = payload['exp']
        print(f'Cookie session exp: {exp}')
        print(f'Current time: {now}')
        print(f'Status: {"VALID" if exp > now else "EXPIRED"}')
        print(f'Expires in: {exp - now} seconds = {(exp - now)/3600:.2f} hours')
        print(f'Cookie expires: {c.get("expires", "session")}')
