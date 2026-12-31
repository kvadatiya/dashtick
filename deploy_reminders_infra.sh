#!/usr/bin/env bash
# DashTick reminders infrastructure (idempotent). Run after deploy_backend.sh.
# REM_MODE=off|mock|live selects the mode. Live mode requires CONFIRM_LIVE=1.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/config.sh"

case "${REM_MODE:-}" in
  ''|off|mock|live) ;;
  *) echo "REM_MODE must be off, mock or live." >&2; exit 1 ;;
esac
if [[ "${REM_MODE:-}" = live && "${CONFIRM_LIVE:-}" != 1 ]]; then
  echo "Live mode sends real WhatsApp messages; rerun with CONFIRM_LIVE=1 to confirm." >&2
  exit 1
fi

if ! aws dynamodb describe-table --table-name "$REM_TABLE" >/dev/null 2>&1; then
  aws dynamodb create-table --table-name "$REM_TABLE" --attribute-definitions AttributeName=pk,AttributeType=S AttributeName=sk,AttributeType=S --key-schema AttributeName=pk,KeyType=HASH AttributeName=sk,KeyType=RANGE --billing-mode PAY_PER_REQUEST >/dev/null
  aws dynamodb wait table-exists --table-name "$REM_TABLE"
fi
aws dynamodb update-time-to-live --table-name "$REM_TABLE" --time-to-live-specification Enabled=true,AttributeName=ttl >/dev/null 2>&1 || true

if [[ -z "${REM_SECRET:-}" ]] && ! aws ssm get-parameter --name "$REM_SECRET_PARAM" >/dev/null 2>&1; then
  python3 - "$DT_TMP/ssm.json" <<'PY'
import json, os, secrets, sys
with open(sys.argv[1], "w") as f:
    json.dump({"Name": os.environ["REM_SECRET_PARAM"], "Type": "SecureString", "Value": secrets.token_urlsafe(48)}, f)
PY
  aws ssm put-parameter --cli-input-json "file://$DT_TMP/ssm.json" >/dev/null
  rm -f "$DT_TMP/ssm.json"
fi
if [[ -n "${WASENDER_TOKEN:-}" && "${STORE_WASENDER_TOKEN:-0}" = 1 ]]; then
  python3 - "$DT_TMP/ssm.json" <<'PY'
import json, os, sys
with open(sys.argv[1], "w") as f:
    json.dump({"Name": os.environ["WASENDER_TOKEN_PARAM"], "Type": "SecureString", "Value": os.environ["WASENDER_TOKEN"], "Overwrite": True}, f)
PY
  aws ssm put-parameter --cli-input-json "file://$DT_TMP/ssm.json" >/dev/null
  rm -f "$DT_TMP/ssm.json"
fi

export ACCT
FN_ARN="$(aws lambda get-function-configuration --function-name "$LAMBDA_FUNCTION" --query FunctionArn --output text)"
export FN_ARN
python3 - "$DT_TMP/trust.json" <<'PY'
import json, os, sys
doc = {"Version": "2012-10-17", "Statement": [{"Effect": "Allow",
       "Principal": {"Service": "scheduler.amazonaws.com"}, "Action": "sts:AssumeRole",
       "Condition": {"StringEquals": {"aws:SourceAccount": os.environ["ACCT"]}}}]}
with open(sys.argv[1], "w") as f:
    json.dump(doc, f)
PY
if ! aws iam get-role --role-name "$SCHEDULER_ROLE" >/dev/null 2>&1; then
  aws iam create-role --role-name "$SCHEDULER_ROLE" --assume-role-policy-document "file://$DT_TMP/trust.json" >/dev/null
  sleep 8
fi
export SCHED_ROLE_ARN="$(aws iam get-role --role-name "$SCHEDULER_ROLE" --query Role.Arn --output text)"

python3 - "$DT_TMP" <<'PY'
import json, os, sys
from pathlib import Path
d = Path(sys.argv[1]); e = os.environ
r, a = e["AWS_REGION"], e["ACCT"]
scheduler = {"Version": "2012-10-17", "Statement": [
    {"Effect": "Allow", "Action": "lambda:InvokeFunction", "Resource": e["FN_ARN"]}]}
lam = {"Version": "2012-10-17", "Statement": [
    {"Effect": "Allow",
     "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:Query", "dynamodb:BatchGetItem"],
     "Resource": [f"arn:aws:dynamodb:{r}:{a}:table/{e['REM_TABLE']}", f"arn:aws:dynamodb:{r}:{a}:table/{e['LISTS_TABLE']}"]},
    {"Effect": "Allow", "Action": "scheduler:CreateSchedule", "Resource": f"arn:aws:scheduler:{r}:{a}:schedule/default/dl-rem-*"},
    {"Effect": "Allow", "Action": "iam:PassRole", "Resource": e["SCHED_ROLE_ARN"]},
    {"Effect": "Allow", "Action": "ssm:GetParameter",
     "Resource": [f"arn:aws:ssm:{r}:{a}:parameter/{e[k].lstrip('/')}" for k in ("REM_SECRET_PARAM", "WASENDER_TOKEN_PARAM")]}
]}
(d / "scheduler.json").write_text(json.dumps(scheduler))
(d / "lambda-policy.json").write_text(json.dumps(lam))
PY
aws iam put-role-policy --role-name "$SCHEDULER_ROLE" --policy-name invoke-lists-api --policy-document "file://$DT_TMP/scheduler.json"
aws iam put-role-policy --role-name "$LAMBDA_ROLE" --policy-name dashtick-reminders --policy-document "file://$DT_TMP/lambda-policy.json"

if [[ -n "${SITE_HOST:-}" && "$SITE_HOST" != localhost* ]]; then
  export REM_SITE_URL="https://$SITE_HOST"
elif [[ -n "${DIST_ID:-}" ]]; then
  domain="$(aws cloudfront get-distribution --id "$DIST_ID" --query Distribution.DomainName --output text)"
  export REM_SITE_URL="https://$domain"
else
  REM_SITE_URL=""
  export REM_SITE_URL
fi

aws lambda get-function-configuration --function-name "$LAMBDA_FUNCTION" --query Environment --output json > "$DT_TMP/rem-current.json"
python3 - "$DT_TMP" <<'PY'
import json, os, sys
from pathlib import Path
d = Path(sys.argv[1]); e = os.environ
current = json.loads((d / "rem-current.json").read_text() or "null") or {}
v = dict(current.get("Variables", {}))
v.update({
    "REM_TABLE": e["REM_TABLE"],
    "REM_FN_ARN": e.get("REM_FN_ARN") or e["FN_ARN"],
    "REM_SCHED_ROLE": e.get("REM_SCHED_ROLE") or e["SCHED_ROLE_ARN"],
    "REM_SECRET_PARAM": e["REM_SECRET_PARAM"],
    "WASENDER_TOKEN_PARAM": e["WASENDER_TOKEN_PARAM"],
})
for k in ("REM_SECRET", "WASENDER_TOKEN"):
    if e.get(k):
        v[k] = e[k]
if e.get("REM_MODE"):
    v["REMINDERS_MODE"] = e["REM_MODE"]
if e.get("REM_OPEN"):
    v["REMINDERS_OPEN"] = e["REM_OPEN"]
if e.get("REM_SITE_URL"):
    v["SITE_URL"] = e["REM_SITE_URL"]
v.setdefault("REMINDERS_MODE", "off")
v.setdefault("REMINDERS_OPEN", "0")
(d / "rem-env.json").write_text(json.dumps({"Variables": v}))
print("REMINDERS_MODE=" + v["REMINDERS_MODE"], "REMINDERS_OPEN=" + v["REMINDERS_OPEN"])
PY

if [[ "${REM_MODE:-}" = live ]]; then
  if [[ -n "${WASENDER_TOKEN:-}" ]]; then :; else
    if ! aws ssm get-parameter --name "$WASENDER_TOKEN_PARAM" --query Parameter.Name --output text >/dev/null 2>&1; then
      if ! python3 -c 'import json,sys; sys.exit(0 if json.load(open(sys.argv[1]))["Variables"].get("WASENDER_TOKEN") else 1)' "$DT_TMP/rem-env.json"; then
        echo "Live mode requires WASENDER_TOKEN or the WASENDER_TOKEN_PARAM SSM parameter." >&2
        exit 1
      fi
    fi
  fi
  python3 - "$DT_TMP/rem-env.json" <<'PY'
import json, sys
v = json.load(open(sys.argv[1]))["Variables"]
if not v.get("SITE_URL"):
    raise SystemExit("Set SITE_HOST, or DIST_ID for a CloudFront-only site, before enabling live reminders.")
PY
fi
aws lambda update-function-configuration --function-name "$LAMBDA_FUNCTION" --environment "file://$DT_TMP/rem-env.json" >/dev/null
aws lambda wait function-updated --function-name "$LAMBDA_FUNCTION"
echo "reminders infra ok"
