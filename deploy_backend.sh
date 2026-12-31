#!/usr/bin/env bash
# DashTick backend: DynamoDB (pay-per-request) + Lambda + HTTP API. Idempotent.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/config.sh"

for pair in "$LISTS_TABLE:id" "$LIMITS_TABLE:k"; do
  table="${pair%%:*}"; key="${pair##*:}"
  if ! aws dynamodb describe-table --table-name "$table" >/dev/null 2>&1; then
    aws dynamodb create-table --table-name "$table" --attribute-definitions "AttributeName=$key,AttributeType=S" --key-schema "AttributeName=$key,KeyType=HASH" --billing-mode PAY_PER_REQUEST >/dev/null
    aws dynamodb wait table-exists --table-name "$table"
  fi
  aws dynamodb update-time-to-live --table-name "$table" --time-to-live-specification Enabled=true,AttributeName=ttl >/dev/null 2>&1 || true
done

if ! aws iam get-role --role-name "$LAMBDA_ROLE" >/dev/null 2>&1; then
  aws iam create-role --role-name "$LAMBDA_ROLE" --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' >/dev/null
  aws iam attach-role-policy --role-name "$LAMBDA_ROLE" --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole
  sleep 10
fi

export ACCT
python3 - "$DT_TMP/policy.json" <<'PY'
import json, os, sys
e = os.environ
tables = [e["LISTS_TABLE"], e["LIMITS_TABLE"]]
if e.get("ANALYTICS_TABLE"):
    tables.append(e["ANALYTICS_TABLE"])
resources = [f"arn:aws:dynamodb:{e['AWS_REGION']}:{e['ACCT']}:table/{t}" for t in tables]
doc = {"Version": "2012-10-17", "Statement": [{"Effect": "Allow",
       "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:BatchGetItem"],
       "Resource": resources}]}
with open(sys.argv[1], "w") as f:
    json.dump(doc, f)
PY
aws iam put-role-policy --role-name "$LAMBDA_ROLE" --policy-name dashtick-access --policy-document "file://$DT_TMP/policy.json"

python3 - "$DT_TMP/lambda.zip" <<'PY'
import sys, zipfile
with zipfile.ZipFile(sys.argv[1], "w", zipfile.ZIP_DEFLATED) as z:
    for name in ("handler.py", "reminders.py"):
        z.write("backend/" + name, name)
PY

existing=0
echo '{}' > "$DT_TMP/current.json"
if aws lambda get-function-configuration --function-name "$LAMBDA_FUNCTION" >/dev/null 2>&1; then
  existing=1
  backup_lambda
  aws lambda get-function-configuration --function-name "$LAMBDA_FUNCTION" --query Environment --output json > "$DT_TMP/current.json"
fi

python3 - "$DT_TMP" <<'PY'
import json, os, sys
from pathlib import Path
d = Path(sys.argv[1])
current = json.loads((d / "current.json").read_text() or "null") or {}
v = dict(current.get("Variables", {}))
e = os.environ
key = e.get("OPENAI_API_KEY") or e.get("OPENAI_AUTH")
if key:
    v.pop("OPENAI_AUTH", None)
    v["OPENAI_API_KEY"] = key
if not (v.get("OPENAI_API_KEY") or v.get("OPENAI_AUTH")):
    raise SystemExit("Set OPENAI_API_KEY before deploying the backend.")
for name in ("LISTS_TABLE", "LIMITS_TABLE", "REM_TABLE", "REM_SECRET_PARAM", "WASENDER_TOKEN_PARAM"):
    v[name] = e[name]
for name in ("STT_MODEL", "LLM_MODEL", "REM_SECRET", "WASENDER_TOKEN"):
    if e.get(name):
        v[name] = e[name]
v.setdefault("STT_MODEL", "gpt-4o-mini-transcribe")
v.setdefault("LLM_MODEL", "gpt-6-luna")
if e.get("ANALYTICS_TABLE"):
    v["ANALYTICS_TABLE"] = e["ANALYTICS_TABLE"]
else:
    v.pop("ANALYTICS_TABLE", None)
host = e.get("SITE_HOST", "")
if host and host != "localhost:8000":
    v["SITE_URL"] = "https://" + host
(d / "env.json").write_text(json.dumps({"Variables": v}))
PY

if [[ "$existing" = 1 ]]; then
  aws lambda update-function-code --function-name "$LAMBDA_FUNCTION" --zip-file "fileb://$DT_TMP/lambda.zip" >/dev/null
  aws lambda wait function-updated --function-name "$LAMBDA_FUNCTION"
  aws lambda update-function-configuration --function-name "$LAMBDA_FUNCTION" --environment "file://$DT_TMP/env.json" >/dev/null
  aws lambda wait function-updated --function-name "$LAMBDA_FUNCTION"
else
  role_arn="$(aws iam get-role --role-name "$LAMBDA_ROLE" --query Role.Arn --output text)"
  aws lambda create-function --function-name "$LAMBDA_FUNCTION" --runtime python3.12 --handler handler.lambda_handler --role "$role_arn" --timeout 29 --memory-size 256 --zip-file "fileb://$DT_TMP/lambda.zip" --environment "file://$DT_TMP/env.json" >/dev/null
  aws lambda wait function-active --function-name "$LAMBDA_FUNCTION"
  if [[ -n "${LAMBDA_RESERVED_CONCURRENCY:=20}" && "$LAMBDA_RESERVED_CONCURRENCY" != 0 ]]; then
    aws lambda put-function-concurrency --function-name "$LAMBDA_FUNCTION" --reserved-concurrent-executions "$LAMBDA_RESERVED_CONCURRENCY" >/dev/null
  fi
fi
rm -f "$DT_TMP/env.json" "$DT_TMP/current.json"

FN_ARN="$(aws lambda get-function-configuration --function-name "$LAMBDA_FUNCTION" --query FunctionArn --output text)"
API="$(aws apigatewayv2 get-apis --query "Items[?Name=='$API_NAME'].ApiId | [0]" --output text)"
if [[ -z "$API" || "$API" = None ]]; then
  cors="$(python3 -c '
import json, os
origins = [x.strip() for x in os.environ.get("ALLOWED_ORIGINS", "*").split(",") if x.strip()]
print(json.dumps({"AllowOrigins": origins, "AllowMethods": ["GET", "POST", "OPTIONS"], "AllowHeaders": ["content-type"], "MaxAge": 86400}))
')"
  API="$(aws apigatewayv2 create-api --name "$API_NAME" --protocol-type HTTP --cors-configuration "$cors" --query ApiId --output text)"
else
  if [[ -n "${ALLOWED_ORIGINS:-}" ]]; then
    cors="$(python3 -c '
import json, os
origins = [x.strip() for x in os.environ["ALLOWED_ORIGINS"].split(",") if x.strip()]
print(json.dumps({"AllowOrigins": origins, "AllowMethods": ["GET", "POST", "OPTIONS"], "AllowHeaders": ["content-type"], "MaxAge": 86400}))
')"
    aws apigatewayv2 update-api --api-id "$API" --cors-configuration "$cors" >/dev/null
  fi
fi
if ! aws lambda get-policy --function-name "$LAMBDA_FUNCTION" --query Policy --output text 2>/dev/null | grep -q '"apigw-http"'; then
  aws lambda add-permission --function-name "$LAMBDA_FUNCTION" --statement-id apigw-http --action lambda:InvokeFunction --principal apigateway.amazonaws.com --source-arn "arn:aws:execute-api:$AWS_REGION:$ACCT:$API/*" >/dev/null
fi

INTEG="$(aws apigatewayv2 get-integrations --api-id "$API" --query 'Items[0].IntegrationId' --output text)"
if [[ -z "$INTEG" || "$INTEG" = None ]]; then
  INTEG="$(aws apigatewayv2 create-integration --api-id "$API" --integration-type AWS_PROXY --integration-uri "$FN_ARN" --payload-format-version 2.0 --query IntegrationId --output text)"
fi
for R in 'GET /lists' 'POST /lists' 'GET /lists/{proxy+}' 'POST /lists/{proxy+}'; do
  if ! aws apigatewayv2 get-routes --api-id "$API" --query "Items[?RouteKey=='$R'].RouteId" --output text | grep -q .; then
    aws apigatewayv2 create-route --api-id "$API" --route-key "$R" --target "integrations/$INTEG" >/dev/null
  fi
done
if ! aws apigatewayv2 get-stages --api-id "$API" --query 'Items[].StageName' --output text | grep -q '\$default'; then
  aws apigatewayv2 create-stage --api-id "$API" --stage-name '$default' --auto-deploy --default-route-settings ThrottlingBurstLimit=60,ThrottlingRateLimit=30 >/dev/null
fi
echo "API_URL=https://$API.execute-api.$AWS_REGION.amazonaws.com"
