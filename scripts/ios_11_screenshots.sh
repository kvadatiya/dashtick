#!/usr/bin/env bash
# Capture DashTick 1.1 screens from an iOS simulator. Each simctl call is time-limited.
set -euo pipefail
APP_PATH="${1:?path to DashTick.app}"
OUT="${2:-ios-screenshots}"
mkdir -p "$OUT"

run_limited() {
  local secs="$1"
  shift
  python3 - "$secs" "$@" << 'PY'
import subprocess, sys
secs = float(sys.argv[1])
cmd = sys.argv[2:]
try:
    raise SystemExit(subprocess.run(cmd, timeout=secs).returncode)
except subprocess.TimeoutExpired:
    print(f"Timed out after {secs:g}s: {' '.join(cmd)}", file=sys.stderr)
    raise SystemExit(124)
PY
}

DEVICE="$(xcrun simctl list devices available -j | python3 -c '
import json,sys
data=json.load(sys.stdin)
for runtime, devices in data.get("devices", {}).items():
    if "iOS" not in runtime and "iphone" not in runtime.lower():
        continue
    for d in devices:
        name=d.get("name","")
        if d.get("isAvailable") and ("iPhone 18 Pro" in name or "iPhone 17" in name or "iPhone 16" in name):
            print(d["udid"]); raise SystemExit
')"
test -n "$DEVICE"
run_limited 40 xcrun simctl boot "$DEVICE" || true
run_limited 30 xcrun simctl bootstatus "$DEVICE" -b || true
shot() {
  local mode="$1"
  local name="$2"
  if [ -n "$mode" ]; then
    printf '%s\n' "$mode" > "$APP_PATH/public/ci-shot.txt"
  else
    rm -f "$APP_PATH/public/ci-shot.txt"
  fi
  run_limited 15 xcrun simctl terminate "$DEVICE" app.dashtick || true
  run_limited 40 xcrun simctl install "$DEVICE" "$APP_PATH"
  run_limited 20 xcrun simctl launch "$DEVICE" app.dashtick
  sleep 4
  run_limited 20 xcrun simctl io "$DEVICE" screenshot "$OUT/$name"
}

shot "" "11-home.png"
shot voice "11-voice.png"
shot notify "11-notify.png"
shot notifyoff "11-notifyoff.png"
shot rename "11-rename.png"

echo "Wrote iOS 1.1 screenshots to $OUT"
ls -l "$OUT"
