# DashTick mobile apps

DashTick’s Android app (and the scaffolded iOS app) reuse the existing checklist UI. The web files are **bundled inside the app**. The WebView does not load `https://dashtick.app` as a thin wrapper.

## Why Capacitor, not Expo / React Native

The product is already a complete HTML/CSS/JS checklist: templates, live sync, voice, themes, translations, reminders. Rewriting that in React Native would duplicate the website and drift. Capacitor keeps one shared UI in `frontend/index.html`, adds a thin native shell, and uses official plugins for share, haptics, status bar, splash, keyboard, network, and deep links. An iOS build is the same `mobile/www` bundle plus `mobile/ios`.

Native-only code lives in:

- `frontend/native/bridge.js` and `frontend/native/native.css` (injected only into the app bundle)
- `mobile/android/` and `mobile/ios/`

## App id

`app.dashtick` on both stores. Change it only if that id is taken; then also update `mobile/capacitor.config.json`, the Android package, the iOS bundle id, `assetlinks.json`, and the Apple association file.

## Prerequisites

- Node.js 24+
- Python 3.12+
- JDK 21
- Android SDK with platform 37, build-tools 37, platform-tools
- For iOS: a Mac with Xcode, or a cloud Mac (Codemagic, GitHub `macos` runner, Ionic Appflow)

This Linux environment can build the Android APK. It cannot compile the iOS binary.

## Build the Android debug APK

```bash
cd mobile
npm install
npm run build:web          # writes mobile/www from the shared frontend
npx cap sync android
cd android
./gradlew assembleDebug
```

APK: `mobile/android/app/build/outputs/apk/debug/app-debug.apk`

Install on a device or emulator:

```bash
adb install -r mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

Point the bundle at another API if needed:

```bash
API_URL=https://YOUR_API_ID.execute-api.us-east-1.amazonaws.com python3 scripts/build_mobile.py
```

The live site API currently allows any origin (`Access-Control-Allow-Origin: *`), so the app origin `https://localhost` does not need a backend CORS change.

## Release AAB and GitHub Actions

Workflow: `.github/workflows/android.yml`

If these repository secrets are set, CI builds a **signed release AAB**. Otherwise it builds a **debug APK**.

| Secret | Purpose |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64 of the upload keystore (`.jks`) |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_ALIAS` | Key alias |
| `ANDROID_KEY_PASSWORD` | Key password |

Create a keystore (keep it offline; losing it blocks updates unless Play App Signing is on):

```bash
keytool -genkeypair -v -keystore dashtick-upload.jks -alias dashtick -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 dashtick-upload.jks > dashtick-upload.jks.b64
```

Local signed bundle (optional):

```bash
cd mobile/android
./gradlew bundleRelease \
  -Pandroid.injected.signing.store.file=/absolute/path/dashtick-upload.jks \
  -Pandroid.injected.signing.store.password=… \
  -Pandroid.injected.signing.key.alias=dashtick \
  -Pandroid.injected.signing.key.password=…
```

## Deep links

The site must serve:

- `https://dashtick.app/.well-known/assetlinks.json`
- `https://dashtick.app/.well-known/apple-app-site-association` (`Content-Type: application/json`, no file extension)

Those files are in `frontend/.well-known/` and are copied by `python3 build.py`. `assetlinks.json` already contains the Play signing, deployment, and upload certificate fingerprints. If any of those certificates changes, update the fingerprints and redeploy that file.

`apple-app-site-association` already lists the app id `9X8QLQQYS7.app.dashtick`. Redeploy the frontend so `https://dashtick.app/.well-known/apple-app-site-association` serves that file.

Until those files are deployed, `https://dashtick.app/?l=…` still opens in the browser. The custom scheme `dashtick://list/<12-char-id>` works as soon as the app is installed.

List links today are `https://dashtick.app/?l=<id>`. The app also opens path links `https://dashtick.app/<id>`. The CloudFront function rewrite for those paths is in `edge/pages.js` and takes effect on the next frontend deploy.

## iOS

The Xcode project is in `mobile/ios`. Bundle id `app.dashtick`, display name DashTick. The shared checklist is copied into the app by `npx cap sync ios`. Plugins: App, Browser, Haptics, Keyboard, Network, Share, Splash Screen, Status Bar.

`Info.plist` includes microphone, speech, camera, and photo-library usage strings. Light and dark follow the system (`UIUserInterfaceStyle` = Automatic) and the in-app theme control. Associated Domains is `applinks:dashtick.app` in `App/App.entitlements`. The custom scheme is `dashtick://list/<id>`.

This Linux environment cannot compile iOS. GitHub Actions does that on `macos-latest`.

### What you must supply

Nothing below is in the repo yet. The unsigned simulator build does not need them.

| Secret | What to put there |
| --- | --- |
| `APPLE_TEAM_ID` | 10-character Team ID from [developer.apple.com/account](https://developer.apple.com/account) → Membership details |
| `APP_STORE_CONNECT_API_KEY_ID` | Key ID of an App Store Connect API key with Admin access. Cloud distribution signing needs Admin; App Manager cannot create the distribution certificate. |
| `APP_STORE_CONNECT_ISSUER_ID` | Issuer ID shown above the API keys list |
| `APP_STORE_CONNECT_API_KEY_P8` | Base64 of the downloaded `.p8` file (`base64 -w0 AuthKey_XXXX.p8`) |

Also required before TestFlight:

1. Enroll in the Apple Developer Program.
2. In Certificates, Identifiers & Profiles, register App ID `app.dashtick` with Associated Domains.
3. In App Store Connect, create the app record: platform iOS, name DashTick, bundle id `app.dashtick`, SKU `dashtick-ios`.
4. Deploy the site so `apple-app-site-association` serves `9X8QLQQYS7.app.dashtick`. The Team ID is already in that file.
5. Add the four secrets to the GitHub repository.

The TestFlight job archives unsigned, then `xcodebuild -exportArchive` signs the IPA with an App Store distribution profile via the API key (`-allowProvisioningUpdates` and the authentication key flags). That distribution profile does not need a registered device. A signed archive would ask for a development profile, and Apple issues that only when the team has at least one device. The job does not need a checked-in certificate or provisioning profile. The build number is the GitHub Actions run number.

### CI

Workflow: `.github/workflows/ios.yml`

- **simulator**: every push and pull request on the `xcode-27` runner (Xcode 27 / iOS 27 SDK). Installs deps, builds the web bundle, runs `cap sync ios`, and compiles an unsigned simulator build with `CODE_SIGNING_ALLOWED=NO`. A short 1.1 screenshot step is time-limited and does not block the build.
- **testflight**: only on manual dispatch, or when a tag named `ios-v*` is pushed, and only when all four Apple secrets exist. Branch pushes and pull requests do not upload. Archives unsigned, exports a distribution-signed IPA, and uploads it with `altool`.

Start a TestFlight upload from the branch you want to ship:

```bash
gh workflow run ios.yml --ref cursor/android-capacitor-app-ac9b
```

Or push a release tag:

```bash
git tag ios-v1.0.0
git push origin ios-v1.0.0
```

### Local Mac build

```bash
cd mobile
npm install
npm run build:web
npx cap sync ios
npx cap open ios
```

In Xcode: select the Team, confirm Associated Domains, then run on a simulator.

## What the apps add on top of the website

- Recent lists on the home screen (same local list as the website)
- Offline cache of opened lists; queued ticks/adds sync on reconnect
- Native share sheet
- Android back button returns from a list to home
- Microphone rationale before the system permission prompt
- Light / dark / system theme, including status bar
- App Links / Universal Links

## Tests

```bash
python3 tests/mobile_unit.py
```

That rebuilds `mobile/www` and checks list-link parsing plus the bundled files.

## Deploy notes (website)

These site changes are additive and do not change list APIs:

- Privacy policy at `/privacy/`
- `.well-known` association files
- CloudFront rewrite for `/.well-known/*` and `/<12-char-list-id>`
- Canonical share URLs (`https://dashtick.app/?l=…`)

They take effect only after `./deploy_frontend.sh`. The Lambda backend does not need a change for the app.

## Store listing

Draft Play text, Data safety answers, and screenshot notes: `store/PLAY.md`, `store/DATA_SAFETY.md`. App Store listing, privacy label, and age rating: `store/APPSTORE.md`.
