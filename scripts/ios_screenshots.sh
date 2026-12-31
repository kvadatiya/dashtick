#!/usr/bin/env bash
# Capture App Store simulator screenshots.
# Large phone: iPhone 17 Pro Max (or another Pro Max).
# Smaller phone: a 6.5" class device when the runtime has one, otherwise iPhone 17.
set -euo pipefail

APP_PATH="${1:?path to DashTick.app}"
OUT="${2:-ios-screenshots}"
API="${API_URL:-https://puuasdnoe7.execute-api.us-east-1.amazonaws.com}"
mkdir -p "$OUT"

pick_device() {
  local pattern="$1"
  xcrun simctl list devices available -j | python3 -c '
import json,sys,re
pat=re.compile(sys.argv[1], re.I)
data=json.load(sys.stdin)
for runtime, devices in data.get("devices", {}).items():
    if "iOS" not in runtime:
        continue
    for d in devices:
        if d.get("isAvailable") and pat.search(d.get("name","")):
            print(d["udid"]); raise SystemExit
' "$pattern"
}

ensure_device() {
  local label="$1" pattern="$2" fallback_type="$3"
  local udid
  udid="$(pick_device "$pattern" || true)"
  if [[ -n "$udid" ]]; then
    echo "$udid"
    return
  fi
  local runtime type
  runtime="$(xcrun simctl list runtimes available -j | python3 -c '
import json,sys
rs=[r for r in json.load(sys.stdin).get("runtimes",[]) if r.get("isAvailable") and "iOS" in r.get("name","")]
rs.sort(key=lambda r: r.get("version",""))
print(rs[-1]["identifier"] if rs else "")
')"
  type="$(xcrun simctl list devicetypes -j | python3 -c '
import json,sys
want=sys.argv[1]
for d in json.load(sys.stdin).get("devicetypes",[]):
    if d.get("name")==want:
        print(d["identifier"]); raise SystemExit
' "$fallback_type" || true)"
  if [[ -z "$runtime" || -z "$type" ]]; then
    echo "No simulator for $label" >&2
    return 1
  fi
  xcrun simctl create "DashTick $label" "$type" "$runtime"
}

create_list() {
  python3 - << 'PY'
import json, os, urllib.request
api=os.environ.get("API_URL","https://puuasdnoe7.execute-api.us-east-1.amazonaws.com")
body=json.dumps({"title":"Groceries","emoji":"🛒","seed":[
  {"text":"Milk","catName":"Dairy & Eggs"},
  {"text":"Eggs","catName":"Dairy & Eggs"},
  {"text":"Bread","catName":"Bakery"},
  {"text":"Bananas","catName":"Produce"}
]}).encode()
req=urllib.request.Request(api+"/lists", data=body, headers={"Content-Type":"application/json"})
with urllib.request.urlopen(req, timeout=30) as r:
    print(json.load(r)["id"])
PY
}

confirm_open() {
  # simctl openurl shows an "Open in DashTick?" sheet on current iOS.
  osascript << 'EOF' || true
tell application "System Events"
  repeat 20 times
    try
      if exists (button "Open" of window 1 of process "Simulator") then
        click button "Open" of window 1 of process "Simulator"
        return
      end if
    end try
    delay 0.4
  end repeat
end tell
EOF
}

shot() {
  local udid="$1" name="$2"
  xcrun simctl io "$udid" screenshot "$OUT/$name.png"
}

capture_on() {
  local label="$1" pattern="$2" fallback_type="$3"
  local udid
  udid="$(ensure_device "$label" "$pattern" "$fallback_type")"
  echo "Using $label simulator $udid"
  xcrun simctl boot "$udid" >/dev/null 2>&1 || true
  xcrun simctl bootstatus "$udid" -b
  open -a Simulator --args -CurrentDeviceUDID "$udid" || true
  xcrun simctl uninstall "$udid" app.dashtick >/dev/null 2>&1 || true
  xcrun simctl install "$udid" "$APP_PATH"
  xcrun simctl launch "$udid" app.dashtick
  sleep 10
  shot "$udid" "${label}-home"

  local list_id
  list_id="$(API_URL="$API" create_list)"
  xcrun simctl terminate "$udid" app.dashtick >/dev/null 2>&1 || true
  xcrun simctl openurl "$udid" "dashtick://list/${list_id}"
  confirm_open
  sleep 8
  shot "$udid" "${label}-list"

  xcrun simctl openurl "$udid" "dashtick://list/${list_id}?dtshot=share"
  confirm_open
  sleep 6
  shot "$udid" "${label}-share"
  xcrun simctl terminate "$udid" app.dashtick >/dev/null 2>&1 || true
  xcrun simctl shutdown "$udid" >/dev/null 2>&1 || true
}

capture_on "6.7" "iPhone 17 Pro Max|iPhone 16 Pro Max|iPhone 15 Pro Max" "iPhone 17 Pro Max"
capture_on "6.5" "iPhone 14 Plus|iPhone 11 Pro Max|iPhone 15 Plus|iPhone 13 Pro Max" "iPhone 14 Plus"
echo "Screenshots in $OUT"
ls -l "$OUT"
