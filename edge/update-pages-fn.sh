#!/usr/bin/env bash
# Create or update and publish the CloudFront viewer-request function.
# Run build.py first (deploy_frontend.sh does both).
set -euo pipefail
if [[ -z "${DT_ROOT:-}" ]]; then
  source "$(dirname "${BASH_SOURCE[0]}")/../config.sh"
fi
if [[ ! -f edge-out/pages.js ]]; then
  echo "edge-out/pages.js is missing; run python3 build.py first." >&2
  exit 1
fi
if aws cloudfront describe-function --name "$CLOUDFRONT_FUNCTION" --stage DEVELOPMENT > "$DT_TMP/edge.json" 2>/dev/null; then
  backup="${BACKUP_DIR:-$DT_ROOT/backups}/$(date -u +%Y%m%dT%H%M%SZ)-edge"
  mkdir -p "$backup"
  aws cloudfront get-function --name "$CLOUDFRONT_FUNCTION" --stage DEVELOPMENT "$backup/pages.js" >/dev/null
  ET="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["ETag"])' "$DT_TMP/edge.json")"
  ET="$(aws cloudfront update-function --name "$CLOUDFRONT_FUNCTION" --if-match "$ET" --function-config Comment="DashTick page routing",Runtime=cloudfront-js-2.0 --function-code fileb://edge-out/pages.js --query ETag --output text)"
else
  ET="$(aws cloudfront create-function --name "$CLOUDFRONT_FUNCTION" --function-config Comment="DashTick page routing",Runtime=cloudfront-js-2.0 --function-code fileb://edge-out/pages.js --query ETag --output text)"
fi

cat > "$DT_TMP/event.json" <<'JSON'
{"version":"1.0","context":{"eventType":"viewer-request"},"request":{"method":"GET","uri":"/shared-checklist-app/","querystring":{},"headers":{"host":{"value":"example.com"}},"cookies":{}}}
JSON
# The event requires a viewer IP; use a documentation-only address.
python3 - "$DT_TMP/event.json" <<'PY'
import json, sys
with open(sys.argv[1]) as f:
    d = json.load(f)
d["viewer"] = {"ip": "192.0.2.1"}
with open(sys.argv[1], "w") as f:
    json.dump(d, f)
PY
result="$(aws cloudfront test-function --name "$CLOUDFRONT_FUNCTION" --if-match "$ET" --stage DEVELOPMENT --event-object "fileb://$DT_TMP/event.json" --query 'TestResult.FunctionErrorMessage' --output text)"
if [[ -n "$result" && "$result" != None ]]; then
  echo "CloudFront function test failed: $result" >&2
  exit 1
fi
aws cloudfront publish-function --name "$CLOUDFRONT_FUNCTION" --if-match "$ET" --query FunctionSummary.Status --output text >/dev/null
EDGE_ARN="$(aws cloudfront describe-function --name "$CLOUDFRONT_FUNCTION" --stage LIVE --query 'FunctionSummary.FunctionMetadata.FunctionARN' --output text)"
echo "Published CloudFront function $CLOUDFRONT_FUNCTION"
