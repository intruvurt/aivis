import json, time, base64
data = json.load(open(r'c:\Users\Ma$e\Desktop\aivis\aivis\testing-agent\storage_state.json'))
for item in data['cookies']:
    if item['name'] == 'aivis_session':
        token = item['value']
        parts = token.split('.')
        payload = json.loads(base64.urlsafe_b64decode(parts[1] + '=='))
        print('Token exp:', payload.get('exp'), '=', time.strftime('%Y-%m-%d %H:%M:%S UTC', time.gmtime(payload.get('exp',0))))
        print('Current time:', int(time.time()), '=', time.strftime('%Y-%m-%d %H:%M:%S UTC', time.gmtime()))
        print('time.time() > exp:', time.time() > payload.get('exp', 0))
        print('time.time() > exp - 30:', time.time() > payload.get('exp', 0) - 30)
        break
