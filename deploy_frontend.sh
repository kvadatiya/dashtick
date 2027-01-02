#!/usr/bin/env bash
# Builds the site and deploys it to S3 + CloudFront (creates them on first run).
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/config.sh"
: "${S3_BUCKET:?Set S3_BUCKET to a globally unique bucket name}"
B="$S3_BUCKET"
SITE_HOST="${SITE_HOST:-}"
CERT="${ACM_CERT_ARN:-}"
if [[ -n "$CERT" && -z "$SITE_HOST" ]] || [[ -z "$CERT" && -n "$SITE_HOST" ]]; then
  echo "Set both SITE_HOST and ACM_CERT_ARN for a custom domain, or neither for the default CloudFront domain." >&2
  exit 1
fi
if [[ -n "$SITE_HOST" && ( "$SITE_HOST" = localhost* || "$SITE_HOST" = 127.0.0.1* ) ]]; then
  echo "For an AWS deployment, leave SITE_HOST empty or set it to your public domain." >&2
  exit 1
fi

if [[ -z "${API_URL:-}" ]]; then
  API="$(aws apigatewayv2 get-apis --query "Items[?Name=='$API_NAME'].ApiId | [0]" --output text)"
  if [[ -z "$API" || "$API" = None ]]; then
    echo "API Gateway '$API_NAME' not found. Deploy the backend or set API_URL." >&2
    exit 1
  fi
  API_URL="https://$API.execute-api.$AWS_REGION.amazonaws.com"
fi
export API_URL

DIST="${DIST_ID:-}"
if [[ -z "$DIST" ]]; then
  DIST="$(aws cloudfront list-distributions --query "DistributionList.Items[?Origins.Items[0].DomainName=='$B.s3.$AWS_REGION.amazonaws.com'].Id | [0]" --output text)"
  if [[ "$DIST" = None ]]; then DIST=""; fi
fi

# A new distribution without a custom domain gets its hostname only after creation.
# Render once before uploading, after the distribution hostname is known.
prepare_build() {
  local rendered_host="$SITE_HOST"
  if [[ -z "$rendered_host" ]]; then
    rendered_host="$(aws cloudfront get-distribution --id "$DIST" --query Distribution.DomainName --output text)"
  fi
  SITE_HOST="$rendered_host" python3 build.py
}

if ! aws s3api head-bucket --bucket "$B" >/dev/null 2>&1; then
  if [[ "$AWS_REGION" = us-east-1 ]]; then
    aws s3api create-bucket --bucket "$B" >/dev/null
  else
    aws s3api create-bucket --bucket "$B" --create-bucket-configuration "LocationConstraint=$AWS_REGION" >/dev/null
  fi
  aws s3api put-public-access-block --bucket "$B" --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
else
  backup="${BACKUP_DIR:-$DT_ROOT/backups}/$(date -u +%Y%m%dT%H%M%SZ)-frontend"
  mkdir -p "$backup"
  aws s3 sync "s3://$B" "$backup/site" --only-show-errors
  echo "Backup saved to $backup"
fi

if [[ -z "$DIST" ]]; then
  # Create the viewer function before creating the distribution.
  python3 build.py
  source edge/update-pages-fn.sh
  OAC="$(aws cloudfront list-origin-access-controls --query "OriginAccessControlList.Items[?Name=='$B-oac'].Id | [0]" --output text)"
  if [[ -z "$OAC" || "$OAC" = None ]]; then
    OAC="$(aws cloudfront create-origin-access-control --origin-access-control-config "Name=$B-oac,SigningProtocol=sigv4,SigningBehavior=always,OriginAccessControlOriginType=s3" --query OriginAccessControl.Id --output text)"
  fi
  export B DIST EDGE_ARN OAC SITE_HOST CERT AWS_REGION
  python3 - "$DT_TMP/dist.json" <<'PY'
import json, os, sys, time
e = os.environ
b = e["B"]
redirects = [h.strip() for h in e.get("REDIRECT_HOSTS", "").split(",") if h.strip()]
aliases = ([e["SITE_HOST"]] if e["SITE_HOST"] else []) + redirects
viewer = {"CloudFrontDefaultCertificate": True}
if e["CERT"]:
    viewer = {"ACMCertificateArn": e["CERT"], "SSLSupportMethod": "sni-only", "MinimumProtocolVersion": "TLSv1.2_2021"}
config = {
    "CallerReference": f"dashtick-{time.time_ns()}",
    "Aliases": {"Quantity": len(aliases), "Items": aliases},
    "DefaultRootObject": "index.html",
    "Origins": {"Quantity": 1, "Items": [{"Id": "s3", "DomainName": f"{b}.s3.{e['AWS_REGION']}.amazonaws.com",
        "S3OriginConfig": {"OriginAccessIdentity": ""}, "OriginAccessControlId": e["OAC"]}]},
    "DefaultCacheBehavior": {
        "TargetOriginId": "s3", "ViewerProtocolPolicy": "redirect-to-https",
        # AWS managed CachingOptimized policy (same ID for every AWS account).
        "CachePolicyId": "658327ea-f89d-4fab-a63d-7e88639e58f6", "Compress": True,
        "AllowedMethods": {"Quantity": 2, "Items": ["GET", "HEAD"]},
        "FunctionAssociations": {"Quantity": 1, "Items": [{"FunctionARN": e["EDGE_ARN"], "EventType": "viewer-request"}]}
    },
    "CustomErrorResponses": {"Quantity": 2, "Items": [
        {"ErrorCode": 403, "ResponsePagePath": "/404.html", "ResponseCode": "404", "ErrorCachingMinTTL": 10},
        {"ErrorCode": 404, "ResponsePagePath": "/404.html", "ResponseCode": "404", "ErrorCachingMinTTL": 10}
    ]},
    "Comment": "DashTick", "Enabled": True, "HttpVersion": "http2and3", "PriceClass": "PriceClass_100",
    "ViewerCertificate": viewer
}
with open(sys.argv[1], "w") as f:
    json.dump(config, f)
PY
  DIST="$(aws cloudfront create-distribution --distribution-config "file://$DT_TMP/dist.json" --query Distribution.Id --output text)"
  aws s3api put-bucket-policy --bucket "$B" --policy "{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"cloudfront.amazonaws.com"},"Action":"s3:GetObject","Resource":"arn:aws:s3:::$B/*","Condition":{"StringEquals":{"AWS:SourceArn":"arn:aws:cloudfront::$ACCT:distribution/$DIST"}}}]}"
  prepare_build
  source edge/update-pages-fn.sh
else
  prepare_build
  source edge/update-pages-fn.sh
  # Attach the function to an existing distribution if it is not already associated.
  aws cloudfront get-distribution-config --id "$DIST" > "$DT_TMP/existing-dist.json"
  export EDGE_ARN
  changed="$(python3 - "$DT_TMP" <<'PY'
import json, os, sys
from pathlib import Path
d = Path(sys.argv[1])
current = json.loads((d / "existing-dist.json").read_text())
cfg = current["DistributionConfig"]
default = cfg["DefaultCacheBehavior"]
items = default.get("FunctionAssociations", {}).get("Items", [])
desired = {"FunctionARN": os.environ["EDGE_ARN"], "EventType": "viewer-request"}
changed = desired not in items
if changed:
    if any(x.get("EventType") == "viewer-request" for x in items):
        raise SystemExit("The distribution already has a different viewer-request function; refusing to replace it.")
    default["FunctionAssociations"] = {"Quantity": len(items) + 1, "Items": items + [desired]}
    (d / "next-dist.json").write_text(json.dumps(cfg))
(d / "etag").write_text(current["ETag"])
print("yes" if changed else "no")
PY
)"
  if [[ "$changed" = yes ]]; then
    backup="${BACKUP_DIR:-$DT_ROOT/backups}/$(date -u +%Y%m%dT%H%M%SZ)-distribution"
    mkdir -p "$backup"
    cp "$DT_TMP/existing-dist.json" "$backup/distribution.json"
    aws cloudfront update-distribution --id "$DIST" --if-match "$(cat "$DT_TMP/etag")" --distribution-config "file://$DT_TMP/next-dist.json" >/dev/null
  fi
fi

python3 - "$B" <<'PY'
import mimetypes, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

bucket = sys.argv[1]
root = Path("site-out")
types = {".html": "text/html; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
         ".jpg": "image/jpeg", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json",
         ".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".json": "application/json"}

def upload(p):
    key = p.relative_to(root).as_posix()
    text = p.read_bytes()
    if p.suffix in (".html", ".txt", ".xml") and (b"__SITE_URL__" in text or b"__API_URL__" in text):
        raise SystemExit(f"Unreplaced placeholder in {key}")
    content_type = "text/html; charset=utf-8" if key == "how-to" else types.get(p.suffix, mimetypes.guess_type(key)[0] or "application/octet-stream")
    if key.endswith("apple-app-site-association") or key.endswith("assetlinks.json"):
        content_type = "application/json"
    cache = "no-cache" if key in ("index.html", "robots.txt", "sitemap.xml") or key.startswith(".well-known/") else "max-age=300"
    if p.suffix in (".png", ".svg", ".ico", ".jpg"):
        cache = "public,max-age=86400"
    subprocess.run(["aws", "s3", "cp", str(p), f"s3://{bucket}/{key}", "--content-type", content_type,
                    "--cache-control", cache, "--only-show-errors"], check=True)

files = [p for p in root.rglob("*") if p.is_file()]
with ThreadPoolExecutor(max_workers=8) as pool:
    list(pool.map(upload, files))
print(f"Uploaded {len(files)} files")
PY

aws cloudfront create-invalidation --distribution-id "$DIST" --paths '/*' >/dev/null
echo "DIST_ID=$DIST DOMAIN=$(aws cloudfront get-distribution --id "$DIST" --query Distribution.DomainName --output text)"
