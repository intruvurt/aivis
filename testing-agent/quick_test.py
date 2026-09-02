"""Quick test: verify BrowserSession uses correct base_url."""
import sys, os, traceback

f = open("quick_test_out.txt", "w")
f.write("started\n")
f.flush()

try:
    sys.path.insert(0, "testing-agent")
    os.environ["AIVIS_STORAGE_STATE"] = os.path.abspath("testing-agent/storage_state.json")
    from aivis_testing_agent import BrowserSession

    s = BrowserSession(base_url="https://aivis.biz")
    f.write("BrowserSession created, base_url=" + s.base_url + "\n")
    f.flush()
    s.start()
    f.write("start() called, base_url=" + s.base_url + "\n")
    f.flush()
    try:
        r = s.navigate_to("/app/scan")
        f.write("navigate result:" + str(r) + "\n")
    except Exception as e:
        f.write("navigate error:" + str(e) + "\n")
        f.write(traceback.format_exc())
    f.flush()
    s.stop()
    f.write("done\n")
except Exception as e:
    f.write("outer error:" + str(e) + "\n")
    f.write(traceback.format_exc())
f.close()
print("check quick_test_out.txt")
