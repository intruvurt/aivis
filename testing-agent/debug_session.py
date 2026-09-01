"""Check if the aivis_session token from storage_state is valid."""
import json, urllib.request, urllib.parse

path = "C:\\Users\\Ma$e\\Desktop\\aivis\\aivis\\testing-agent\\storage_state.json"
with open(path) as f:
    state = json.load(f)

session_cookie = None
for c in state["cookies"]:
    if c["name"] == "aivis_session":
        session_cookie = c["value"]
        print(f"Session cookie found: domain={c['domain']} sameSite={c.get('sameSite')} secure={c['secure']} httpOnly={c['httpOnly']}")
        break

if not session_cookie:
    print("NO session cookie in storage_state!")
else:
    # Try API call with the session cookie
    req = urllib.request.Request(
        "https://api.aivis.biz/api/user/me",
        headers={
            "Cookie": f"aivis_session={session_cookie}",
            "User-Agent": "AiVIS-Debug/1.0",
        }
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read())
            print(f"API /api/user/me → {resp.status}")
            print(f"User data: {json.dumps(data, indent=2)}")
    except urllib.error.HTTPError as e:
        body = e.read().decode()[:500]
        print(f"API /api/user/me → {e.code} {e.reason}")
        print(f"Body: {body}")
    except Exception as e:
        print(f"API error: {e}")
