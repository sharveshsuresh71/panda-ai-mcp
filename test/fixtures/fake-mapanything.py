# Test double for scripts/map_anything_low.py: checks arguments and reports success or a set error.
import json, os, sys
args = sys.argv[1:]
get = lambda k: args[args.index(k) + 1] if k in args else None
if get("--device") == "fail":
    print(json.dumps({"ok": False, "error": "fake failure"})); sys.exit(2)
views = int(get("--max-views"))
if views < 1 or views > 64:
    print(json.dumps({"ok": False, "error": "max-views must be between 1 and 64"})); sys.exit(2)
print("loading model...")
print(json.dumps({"ok": True, "views": min(views, 3), "output": get("--output"), "device": "cpu"}))
