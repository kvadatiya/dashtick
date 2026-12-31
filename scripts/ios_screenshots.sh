#!/usr/bin/env bash
# Capture App Store simulator screenshots for 6.7" and 6.5" iPhones.
# Expects a built DashTick.app and a booted or bootable simulator runtime.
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
    if "iOS" not in runtime and "iphoneos" not in runtime.lower():
        continue
    for d in devices:
        if d.get("isAvailable") and pat.search(d.get("name","")):
            print(d["udid"]); raise SystemExit
' "$pattern"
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

shot() {
  local udid="$1" name="$2"
  xcrun simctl io "$udid" screenshot "$OUT/$name.png"
}

capture_on() {
  local label="$1" pattern="$2"
  local udid
  udid="$(pick_device "$pattern" || true)"
  if [[ -z "$udid" ]]; then
    echo "No simulator matched $pattern" >&2
    return 1
  fi
  echo "Using $label simulator $udid"
  xcrun simctl boot "$udid" >/dev/null 2>&1 || true
  xcrun simctl bootstatus "$udid" -b
  xcrun simctl uninstall "$udid" app.dashtick >/dev/null 2>&1 || true
  xcrun simctl install "$udid" "$APP_PATH"
  xcrun simctl launch "$udid" app.dashtick
  sleep 8
  shot "$udid" "${label}-home"

  local list_id
  list_id="$(API_URL="$API" create_list)"
  xcrun simctl openurl "$udid" "dashtick://list/${list_id}"
  sleep 8
  shot "$udid" "${label}-list"

  xcrun simctl openurl "$udid" "dashtick://list/${list_id}?dtshot=share"
  sleep 6
  shot "$udid" "${label}-share"
  xcrun simctl terminate "$udid" app.dashtick >/dev/null 2>&1 || true
}

# Prefer current 6.7" and 6.5" class devices, then fall back to nearby names.
capture_on "6.7" "iPhone 1[6-9] Pro Max|iPhone 15 Pro Max|iPhone 14 Pro Max|iPhone 16 Plus"
capture_on "6.5" "iPhone 14 Plus|iPhone 11 Pro Max|iPhone 15 Plus|iPhone 13 Pro Max|iPhone 12 Pro Max"
echo "Screenshots in $OUT"
ls -l "$OUT"
