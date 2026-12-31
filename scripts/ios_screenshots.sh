#!/usr/bin/env bash
# Capture App Store simulator screenshots.
# 6.9" iPhone: 1320x2868. 6.5" iPhone: 1284x2778.
# 13" iPad: 2064x2752 or 2048x2732.
set -euo pipefail

APP_PATH="${1:?path to DashTick.app}"
OUT="${2:-ios-screenshots}"
API="${API_URL:-https://puuasdnoe7.execute-api.us-east-1.amazonaws.com}"
mkdir -p "$OUT"

need_cmd() {
  command -v "$1" >/dev/null 2>&1 || { echo "Missing $1" >&2; exit 1; }
}
need_cmd tesseract
need_cmd sips
need_cmd python3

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

status_bar() {
  local udid="$1"
  xcrun simctl status_bar "$udid" override \
    --time "9:41" \
    --dataNetwork wifi \
    --wifiMode active \
    --wifiBars 3 \
    --cellularMode active \
    --cellularBars 4 \
    --batteryState charged \
    --batteryLevel 100
}

app_container() {
  xcrun simctl get_app_container "$1" app.dashtick app
}

clear_open() {
  local app
  app="$(app_container "$1")"
  rm -f "$app/public/ci-open.txt"
}

open_list() {
  local udid="$1" list_id="$2" mode="${3:-list}"
  local app
  app="$(app_container "$udid")"
  printf '%s %s\n' "$list_id" "$mode" > "$app/public/ci-open.txt"
  xcrun simctl terminate "$udid" app.dashtick >/dev/null 2>&1 || true
  status_bar "$udid"
  xcrun simctl launch "$udid" app.dashtick
}

ocr() {
  tesseract "$1" stdout --psm 6 2>/dev/null || true
}

shot_size() {
  local file="$1"
  local w h
  w="$(sips -g pixelWidth "$file" | awk '/pixelWidth/{print $2}')"
  h="$(sips -g pixelHeight "$file" | awk '/pixelHeight/{print $2}')"
  echo "${w}x${h}"
}

assert_size() {
  local file="$1" allowed="$2"
  local size
  size="$(shot_size "$file")"
  case " $allowed " in
    *" $size "*) ;;
    *) echo "$file is $size, expected one of: $allowed" >&2; exit 1 ;;
  esac
}

wait_for() {
  local udid="$1" dest="$2" want="$3" reject="${4:-}"
  local i text
  for i in $(seq 1 45); do
    status_bar "$udid"
    xcrun simctl io "$udid" screenshot "$dest" >/dev/null
    text="$(ocr "$dest")"
    if printf '%s\n' "$text" | grep -Eiq "$want"; then
      if [[ -z "$reject" ]] || ! printf '%s\n' "$text" | grep -Eiq "$reject"; then
        if printf '%s\n' "$text" | grep -Eq '9:41'; then
          echo "Ready $dest"
          return 0
        fi
        echo "Content ready but status bar is not 9:41 yet ($dest)"
      fi
    fi
    sleep 2
  done
  echo "Timed out waiting for /$want/ in $dest" >&2
  echo "Last OCR:" >&2
  ocr "$dest" >&2 || true
  return 1
}

capture_on() {
  local label="$1" pattern="$2" fallback_type="$3" allowed="$4"
  local udid list_id
  udid="$(ensure_device "$label" "$pattern" "$fallback_type")"
  echo "Using $label simulator $udid"
  xcrun simctl boot "$udid" >/dev/null 2>&1 || true
  xcrun simctl bootstatus "$udid" -b
  open -a Simulator --args -CurrentDeviceUDID "$udid" || true
  status_bar "$udid"
  xcrun simctl uninstall "$udid" app.dashtick >/dev/null 2>&1 || true
  xcrun simctl install "$udid" "$APP_PATH"
  status_bar "$udid"

  list_id="$(API_URL="$API" create_list)"
  echo "$label demo list $list_id"

  # Open the seeded list once so home can show it, then capture home.
  open_list "$udid" "$list_id" list
  wait_for "$udid" "$OUT/${label}-list.png" "Milk" "Loading"
  assert_size "$OUT/${label}-list.png" "$allowed"

  open_list "$udid" "$list_id" speak
  wait_for "$udid" "$OUT/${label}-speak.png" "walkie|talk to" "Loading"
  assert_size "$OUT/${label}-speak.png" "$allowed"

  open_list "$udid" "$list_id" share
  wait_for "$udid" "$OUT/${label}-share.png" "dashtick\\.app|Reading List" "Loading"
  assert_size "$OUT/${label}-share.png" "$allowed"

  clear_open "$udid"
  xcrun simctl terminate "$udid" app.dashtick >/dev/null 2>&1 || true
  status_bar "$udid"
  xcrun simctl launch "$udid" app.dashtick
  wait_for "$udid" "$OUT/${label}-home.png" "Start a list|Your lists|Any checklist" "Loading"
  assert_size "$OUT/${label}-home.png" "$allowed"

  xcrun simctl terminate "$udid" app.dashtick >/dev/null 2>&1 || true
  xcrun simctl status_bar "$udid" clear >/dev/null 2>&1 || true
  xcrun simctl shutdown "$udid" >/dev/null 2>&1 || true
}

capture_on "6.9" "iPhone 17 Pro Max|iPhone 16 Pro Max|iPhone 15 Pro Max" "iPhone 16 Pro Max" "1320x2868"
capture_on "6.5" "iPhone 14 Plus|iPhone 11 Pro Max|iPhone 15 Plus|iPhone 13 Pro Max|iPhone 12 Pro Max" "iPhone 14 Plus" "1284x2778"
capture_on "13" "iPad Pro 13-inch|iPad Pro \\(12.9-inch\\)" "iPad Pro 13-inch (M4)" "2064x2752 2048x2732"
echo "Screenshots in $OUT"
ls -l "$OUT"
