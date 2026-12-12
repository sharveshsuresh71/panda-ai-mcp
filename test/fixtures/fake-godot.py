#!/usr/bin/env python3
# Test double for the Godot binary: prints the check lines the real script would print.
import sys
print("Godot Engine v4.7.2 (fake)")
print("CHECK_PASS phantom_camera")
print("CHECK_FAIL waterways: plugin script missing: plugin.gd")
print("ERROR: fake parse error line", file=sys.stderr)
sys.exit(1)
