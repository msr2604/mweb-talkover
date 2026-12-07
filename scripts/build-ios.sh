#!/bin/sh
# Build the iOS runner once per Xcode version. usage: npm run build:ios -- <simulator-udid>
set -e
[ -n "$1" ] || { echo "usage: npm run build:ios -- <simulator-udid>   (list: xcrun simctl list devices)"; exit 2; }
cd "$(dirname "$0")/../ios"
xcodebuild build-for-testing -project Talkover.xcodeproj -scheme Talkover \
  -destination "id=$1" -derivedDataPath dd -quiet
echo "built: ios/dd"
