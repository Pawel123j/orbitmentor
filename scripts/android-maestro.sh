#!/usr/bin/env bash
# Runs .maestro/storage.yaml against the storage-test APK on a running emulator.
# Usage: scripts/android-maestro.sh <apk> <output-dir>
set -euo pipefail
apk="$1"; out="$2"
pkg=com.orbitmentor.app.storagetest
mkdir -p "$out"
adb wait-for-device
adb install -r "$apk"
{
  echo "device_model=$(adb shell getprop ro.product.model | tr -d '\r')"
  echo "android_release=$(adb shell getprop ro.build.version.release | tr -d '\r')"
  echo "android_sdk=$(adb shell getprop ro.build.version.sdk | tr -d '\r')"
  echo "android_build=$(adb shell getprop ro.build.fingerprint | tr -d '\r')"
  echo "app_version_name=$(adb shell dumpsys package "$pkg" | sed -n 's/.*versionName=//p' | head -1 | tr -d '\r')"
  echo "app_version_code=$(adb shell dumpsys package "$pkg" | sed -n 's/.*versionCode=\([0-9]*\).*/\1/p' | head -1 | tr -d '\r')"
  echo "maestro=$(maestro --version 2>/dev/null | tail -1)"
} | tee "$out/environment.txt"
adb logcat -c || true
status=0
maestro test .maestro/storage.yaml \
  --format junit --output "$out/maestro-junit.xml" \
  --test-output-dir "$out/maestro" --debug-output "$out/maestro-debug" || status=$?
adb logcat -d > "$out/logcat.txt" || true
if [ "$status" -ne 0 ]; then
  # Artifacts are not always downloadable; print the final UI tree to the log.
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true
  adb pull /sdcard/ui.xml "$out/ui-on-failure.xml" >/dev/null 2>&1 || true
  echo "--- UI on failure (text / content-desc) ---"
  grep -o -E '(text|content-desc)="[^"]+"' "$out/ui-on-failure.xml" 2>/dev/null | head -80 || true
fi
echo "maestro_exit=$status" | tee -a "$out/environment.txt"
exit "$status"
