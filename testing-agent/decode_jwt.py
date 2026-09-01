"""Decode JWT payload to check token expiration."""
import json, base64, time

path = "C:\\Users\\Ma$e\\Desktop\\aivis\\aivis\\testing-agent\\storage_state.json"
with open(path) as f:
    state = json.load(f)

for c in state["cookies"]:
    if c["name"] == "aivis_session":
        token = c["value"]
        print(f"Token (first 20): {token[:20]}...")
        try:
            payload_b64 = token.split(".")[1]
            # Add padding
            padding = "=" * (4 - len(payload_b64) % 4)
            payload_b64 += padding
            payload = json.loads(base64.urlsafe_b64decode(payload_b64))
            print(f"Payload: {json.dumps(payload, indent=2)}")
            exp = payload.get("exp")
            if exp:
                print(f"Token expires at (Unix): {exp}")
                print(f"Current time (Unix): {time.time()}")
                print(f"Expired? {time.time() > exp}")
                from datetime import datetime, timezone
                exp_dt = datetime.fromtimestamp(exp, tz=timezone.utc)
                print(f"Expires at (UTC): {exp_dt}")
        except Exception as e:
            print(f"JWT decode error: {e}")
        break
else:
    print("No aivis_session cookie found")
