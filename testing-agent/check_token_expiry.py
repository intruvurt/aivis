import json, base64, time

path = 'c:/Users/Ma$e/Desktop/aivis/aivis/testing-agent/storage_state.json'
with open(path) as f:
    state = json.load(f)

for o in state.get('origins', []):
    for item in o.get('localStorage', []):
        if item['name'] == 'aivis_auth_session_token':
            parts = item['value'].split('.')
            payload = json.loads(base64.urlsafe_b64decode(parts[1] + '=='))
            now = int(time.time())
            exp = payload['exp']
            print(f'Session exp: {exp}')
            print(f'Current time: {now}')
            print(f'Time until expiry: {exp - now} seconds ({ (exp - now) / 3600 } hours)')
            print(f'Status: {"VALID" if exp > now else "EXPIRED"}')
