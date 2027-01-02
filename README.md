# DashTick

DashTick is a free shared checklist app you can talk to. Create any checklist — packing, chores, to-dos, parties, moving, groceries and more — and share it with a link. No account required.

Try it at **[dashtick.app](https://dashtick.app/)**.

## Features

- **Shared lists via link:** everyone with the link can edit the same list, with no sign-up or accounts.
- **AI voice add and cross-off:** say "add milk, eggs and bread" or "we packed the chargers" to update a list by voice.
- **Live sync:** changes appear across the devices viewing a list.
- **Activity bell:** see what other people added, changed or checked off.
- **WhatsApp reminders:** set a reminder for an item after verifying your phone number with a one-time code.
- **Swipe to archive:** archive a list from the home page with Undo; archived lists stay collapsed and can be swiped back to restore them. Archiving affects only the current device.
- Automatic sections, ready-made templates, AI suggestions, text and photo import, duplicate detection, undo, light and dark themes, and translations (English, German, Dutch, French and Italian).
- Installable progressive web app.

## Architecture

```text
Browser
  |
  +--> Amazon CloudFront + CloudFront Function --> Amazon S3 (static frontend)
  |
  +--> Amazon API Gateway --> AWS Lambda (Python) --> Amazon DynamoDB
                                  |
                                  +--> OpenAI (speech transcription and list parsing)
                                  +--> EventBridge Scheduler --> WhatsApp reminders via WasenderAPI
```

```text
frontend/               App, icons, manifest, help page and translations
frontend/pages-src/     Guide content and static page generators
backend/handler.py      Lambda API for lists, voice, imports and activity
backend/reminders.py    Verification and WhatsApp reminders
edge/                   Generic CloudFront routing function and publisher
build.py                Builds the complete static site into site-out/
deploy_*.sh             AWS deployment scripts
tests/                  Python unit tests and Playwright browser tests
mobile/                 Capacitor Android/iOS apps (shared web UI, bundled locally)
```

List links grant access to anyone who has them. Share them only with people who should see and edit the list.

## Build and run locally

Requires Python 3.12+, Bash, the AWS CLI and, for browser tests, Node.js.

```bash
cp .env.example .env
# Set OPENAI_API_KEY and S3_BUCKET in .env
pip install -r requirements.txt
./deploy_backend.sh

# Build the frontend against the API printed by the backend deployment
API_URL=https://YOUR_API_ID.execute-api.us-east-1.amazonaws.com python3 build.py
python3 scripts/serve.py
```

Open http://localhost:8000/. The frontend is static; creating and syncing lists requires a deployed backend. Microphone access requires HTTPS or localhost.

```bash
# Change API_URL whenever you want to point the frontend at another backend.
API_URL=https://api.example.com SITE_HOST=lists.example.com python3 build.py
```

## Deploy to AWS

Configure AWS credentials with `aws configure` or `aws sso login`. The deployment scripts infer the account ID from the active credentials and read settings from `.env`. Shell environment variables override values in `.env`.

Required settings for a first deployment:

- `OPENAI_API_KEY`
- `S3_BUCKET` — a globally unique bucket name

Optional custom domain: set `SITE_HOST` and `ACM_CERT_ARN`. The certificate must be in `us-east-1`. After deployment, point your DNS record to the printed CloudFront domain. Without a custom domain, the site uses its default CloudFront domain. Set `ALLOWED_ORIGINS` to restrict which sites can call the API.

```bash
./deploy_backend.sh
./deploy_frontend.sh
```

The frontend deployment also creates and publishes the CloudFront function. Existing Lambda code and configuration, S3 files, and edge-function code are backed up under `backups/` before being updated. These backups can contain secrets; keep them private.

All configuration options are listed in [`.env.example`](.env.example). If you deploy the Lambda yourself, zip `backend/handler.py` and `backend/reminders.py`, use handler `handler.lambda_handler`, and set the Lambda environment variables for tables, models and `OPENAI_API_KEY`. Never put API keys in frontend files.

### WhatsApp reminders

Reminders are disabled by default. Run the reminder setup after deploying the backend:

```bash
# Create infrastructure and test without sending WhatsApp messages
REM_MODE=mock REM_OPEN=1 ./deploy_reminders_infra.sh

# Enable real messages after setting WASENDER_TOKEN or storing it in SSM
REM_MODE=live REM_OPEN=1 CONFIRM_LIVE=1 ./deploy_reminders_infra.sh

# Disable reminders
REM_MODE=off ./deploy_reminders_infra.sh
```

For a site on the default CloudFront domain, also set `DIST_ID` so reminder messages contain the correct site URL. The reminder secret and WhatsApp token can be supplied as environment variables or read from AWS SSM Parameter Store SecureStrings.

### Content and translations

Edit guide pages in `frontend/pages-src/content.py` and add new guides to `GUIDES` in `frontend/pages-src/brand.py`. Translations are in `frontend/i18n/`. Run `python3 build.py` to regenerate pages, the sitemap and the CloudFront routing function.

## Tests

Run the offline Python tests:

```bash
npm run test:unit
```

Run browser tests against your own deployment or local frontend:

```bash
npm install
npx -y playwright@1.59.1 install chromium
BASE=http://localhost:8000/ API_URL=https://api.example.com ./tests/run-all.sh
```

Tests read environment variables from the shell, not from `.env`. Most browser tests create and modify lists on the target deployment, so use a separate test deployment. Set `CHROME_PATH` to use an installed Chrome browser. Microphone tests generate synthetic audio; real-voice tests need `TEST_AUDIO`, a WAV recording saying "Add milk and eggs ... We got the bread." Reminder integration tests require `REM_MODE=mock` and AWS access to the reminders table. `tests/ai-real.js` makes real OpenAI calls, needs `TEST_IMAGE`, and is excluded from the default suite.

## Mobile apps

Android and iOS shells live in `mobile/`. See [MOBILE.md](MOBILE.md) for the debug APK, release signing, deep links, and the iOS build path. App Store listing drafts are in [store/APPSTORE.md](store/APPSTORE.md).

## License

[MIT](LICENSE) © 2026 Kapil Adatiya

Built by Kapil Adatiya — https://bykapil.com
