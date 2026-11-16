#!/usr/bin/env bash
# TẠM THỜI: cài app lên máy ảo, điều khiển plugin qua WebView DevTools, in log.
set -x
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb logcat -c
adb shell am start -n vn.dochoi.app/.MainActivity
sleep 15
PID=$(adb shell pidof vn.dochoi.app | tr -d '\r')
echo "pid=$PID"
adb forward tcp:9222 localabstract:webview_devtools_remote_$PID
curl -s http://127.0.0.1:9222/json | head -20
timeout 1500 node .github/e2e/drive.mjs 2>&1
adb logcat -d > /tmp/logcat.txt
echo "----- logcat của app (W/E) -----"
grep -E " $PID +[0-9]+ [WEF] |AndroidRuntime|DEBUG   :|libc    :" /tmp/logcat.txt | grep -v -E "CapacitorCookies|Notifying listeners|chromium|AppsFilter" | cut -c1-400 | tail -150
adb shell run-as vn.dochoi.app ls -la files/voices/vieneu-v3-turbo
adb shell df -h /data | tail -2
exit 0
