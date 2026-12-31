#!/usr/bin/env bash
# Shared deployment configuration. Existing environment variables override .env.
DT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DT_ROOT"
if [[ -f "$DT_ROOT/.env" ]]; then
  DT_ENV_EXPORTS="$(PYTHONDONTWRITEBYTECODE=1 python3 "$DT_ROOT/scripts/settings.py")"
  eval "$DT_ENV_EXPORTS"
  unset DT_ENV_EXPORTS
fi

export AWS_PAGER=""
export AWS_DEFAULT_REGION="${AWS_REGION:-${AWS_DEFAULT_REGION:-us-east-1}}"
export AWS_REGION="$AWS_DEFAULT_REGION"
: "${LISTS_TABLE:=dashtick-lists}"
: "${LIMITS_TABLE:=dashtick-limits}"
: "${REM_TABLE:=dashtick-reminders}"
: "${LAMBDA_FUNCTION:=dashtick-api}"
: "${LAMBDA_ROLE:=dashtick-lambda-role}"
: "${API_NAME:=dashtick-http-api}"
: "${SCHEDULER_ROLE:=dashtick-rem-scheduler-role}"
: "${REM_SECRET_PARAM:=/dashtick/rem-secret}"
: "${WASENDER_TOKEN_PARAM:=/dashtick/wasender-token}"
: "${CLOUDFRONT_FUNCTION:=dashtick-pages}"
export LISTS_TABLE LIMITS_TABLE REM_TABLE LAMBDA_FUNCTION LAMBDA_ROLE API_NAME SCHEDULER_ROLE REM_SECRET_PARAM WASENDER_TOKEN_PARAM CLOUDFRONT_FUNCTION

DT_TMP="$(mktemp -d)"
trap 'rm -rf "$DT_TMP"' EXIT
umask 077
ACCT="$(aws sts get-caller-identity --query Account --output text)"

backup_lambda() {
  local dir="${BACKUP_DIR:-$DT_ROOT/backups}/$(date -u +%Y%m%dT%H%M%SZ)-lambda"
  mkdir -p "$dir"
  aws lambda get-function --function-name "$LAMBDA_FUNCTION" --output json > "$DT_TMP/lambda.json"
  python3 - "$dir" <<'PY'
import json, os, sys, urllib.request
from pathlib import Path
d = json.load(open(os.path.join(os.environ["DT_TMP_DIR"], "lambda.json")))
dest = Path(sys.argv[1])
urllib.request.urlretrieve(d["Code"]["Location"], dest / "lambda.zip")
(dest / "configuration.json").write_text(json.dumps(d["Configuration"], indent=2))
PY
  echo "Backup saved to $dir"
}
export DT_TMP_DIR="$DT_TMP"
