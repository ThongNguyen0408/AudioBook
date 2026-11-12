#!/usr/bin/env bash
# TẠM THỜI: cài app lên máy ảo, điều khiển plugin qua WebView DevTools, ghi log.
set -x
mkdir -p /tmp/e2e
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb logcat -c
adb shell am start -n vn.dochoi.app/.MainActivity
sleep 15
PID=$(adb shell pidof vn.dochoi.app | tr -d '\r')
echo "pid=$PID"
adb shell cat /proc/net/unix | grep -o "webview_devtools_remote_[0-9]*" | sort -u
SOCK=$(adb shell cat /proc/net/unix | grep -o "webview_devtools_remote_$PID" | head -1)
adb forward tcp:9222 localabstract:${SOCK:-webview_devtools_remote_$PID}
curl -s http://127.0.0.1:9222/json
timeout 900 node .github/e2e/drive.mjs 2>&1 | tee /tmp/e2e/drive.txt
adb logcat -d > /tmp/e2e/logcat.txt
echo "----- logcat của app (W/E) + AudioTrack -----"
grep -E " $PID +[0-9]+ [WEF] |AudioTrack|AndroidRuntime" /tmp/e2e/logcat.txt | grep -v -E "CapacitorCookies|Notifying listeners|chromium|AppsFilter" | cut -c1-300 | tail -120
adb shell run-as vn.dochoi.app ls -la files files/voices files/voices/* files/espeak-ng-data 2>&1 | head -60
exit 0
