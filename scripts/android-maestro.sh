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
run_flow() {
  maestro test .maestro/storage.yaml \
    --format junit --output "$out/maestro-junit$1.xml" \
    --test-output-dir "$out/maestro$1" --debug-output "$out/maestro-debug$1"
}
status=0
run_flow "" || status=$?
if [ "$status" -ne 0 ]; then
  # Right after emulator boot the first launch sometimes fails within seconds
  # (main CI 2026-12-15: home screen shown, flow failed in 3 s; same commit
  # passed on the PR). Retry once from a clean state; a real regression fails
  # both attempts. The first attempt's output stays in the artifact.
  echo "::warning::Maestro flow failed (exit $status), retrying once"
  echo "maestro_first_attempt_exit=$status" >> "$out/environment.txt"
  adb shell am force-stop "$pkg" || true
  status=0
  run_flow "-retry" || status=$?
fi
adb logcat -d > "$out/logcat.txt" || true
if [ "$status" -ne 0 ]; then
  # Artifacts are not always downloadable; print the final UI tree to the log.
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true
  adb pull /sdcard/ui.xml "$out/ui-on-failure.xml" >/dev/null 2>&1 || true
  echo "--- App crash / JS errors in logcat ---"
  grep -E -A25 'FATAL EXCEPTION|ReactNativeJS.*(Error|error)|AndroidRuntime' "$out/logcat.txt" 2>/dev/null | head -120 || true
  echo "--- Maestro: failing step ---"
  for f in "$out"/maestro-debug*/*/maestro.log "$out"/maestro-debug*/maestro.log; do
    [ -f "$f" ] && grep -E -i 'fail|error|exception|not found|timed out' "$f" | tail -25
  done 2>/dev/null || true
  echo "--- UI on failure (text / content-desc) ---"
  grep -o -E '(text|content-desc)="[^"]+"' "$out/ui-on-failure.xml" 2>/dev/null | head -80 || true
fi
echo "maestro_exit=$status" | tee -a "$out/environment.txt"
exit "$status"
