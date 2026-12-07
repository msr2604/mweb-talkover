#!/bin/sh
# Print on-screen text with its bounds (uiautomator). Handy for setup; only works while TalkBack is off.
ADB="${ANDROID_HOME:-$HOME/Library/Android/sdk}/platform-tools/adb"
"$ADB" shell uiautomator dump /sdcard/ui.xml >/dev/null
"$ADB" shell cat /sdcard/ui.xml | python3 -c '
import re, sys
for node in re.findall(r"<node [^>]*>", sys.stdin.read()):
    get = lambda k: re.search(k + r"=\"([^\"]*)\"", node).group(1)
    if get("text") or get("content-desc"):
        print(repr(get("text")), repr(get("content-desc")), get("bounds"))'
