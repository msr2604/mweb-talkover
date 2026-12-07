#!/bin/zsh
# print visible texts/descs with bounds from uiautomator dump
A=~/Library/Android/sdk/platform-tools/adb
$A shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; $A shell cat /sdcard/ui.xml | python3 -c '
import sys,re
x=sys.stdin.read()
for m in re.finditer(r"<node [^>]*>",x):
    n=m.group(0); t=re.search(r"text=\"([^\"]*)\"",n).group(1); d=re.search(r"content-desc=\"([^\"]*)\"",n).group(1); b=re.search(r"bounds=\"([^\"]*)\"",n).group(1)
    if t or d: print(repr(t),repr(d),b)'
