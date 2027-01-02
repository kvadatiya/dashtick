# Google Play Data safety — draft answers

Use these answers in Play Console → App content → Data safety. They match the privacy policy at `/privacy/`.

## Overview

- Does the app collect or share user data? **Yes**
- Is all user data encrypted in transit? **Yes** (HTTPS)
- Do you provide a way for users to request that their data is deleted? **Yes** — users can delete list items (the list is the data). There is no account. Contact the developer to ask for help removing a list if they still have the link.
- Independent security review: **No**

## Data types

### Personal info

| Type | Collected | Shared | Purpose | Optional |
| --- | --- | --- | --- | --- |
| Phone number | No in the Android and iOS apps as of 1.1. The website still collects a phone number only if the user sets a WhatsApp reminder | Website only: WasenderAPI, to send that reminder | App functionality | Yes |

No name, email, address, or user IDs for accounts.

### Messages / Audio

| Type | Collected | Shared | Purpose | Optional |
| --- | --- | --- | --- | --- |
| Voice or sound recordings | Yes, only when the user taps Speak | Yes, with OpenAI for transcription | App functionality | Yes |
| Other user-generated content | Yes — list titles and items | Yes — anyone with the list link; OpenAI for AI features | App functionality | Lists are the product; AI features are optional |

Audio is processed ephemerally. DashTick does not keep a recording library.

### Photos

| Type | Collected | Shared | Purpose | Optional |
| --- | --- | --- | --- | --- |
| Photos | Yes, only if the user imports a photo of a list | Yes, with OpenAI to read the list | App functionality | Yes |

### App activity / App info and performance

| Type | Collected | Shared | Purpose | Optional |
| --- | --- | --- | --- | --- |
| Other actions (coarse events such as list created) | Only if the operator enables analytics | No | Analytics | Yes |

Default production analytics are off unless `ANALYTICS_TABLE` / analytics script are configured.

### Device or other IDs

| Type | Collected | Shared | Purpose | Optional |
| --- | --- | --- | --- | --- |
| Device or other IDs | Anonymous client id generated on device | No (sent to the API only to hide your own activity) | App functionality | No |

This id is not an advertising ID.

## Data sharing

- **OpenAI**: voice, list text, and optional photos, to run AI features
- **WasenderAPI**: phone number and reminder text, only if a WhatsApp reminder is set on the website. The 1.1 apps schedule reminders as local notifications and do not send a phone number to WasenderAPI.
- **AWS**: hosting

Data is not sold. Data is not used for advertising.

## Permissions declaration (Play)

- Microphone: voice checklist commands
- Notifications: optional local reminders, requested when the user first sets a reminder
- Exact alarms: used so a reminder can appear at the chosen time
- The app does not request location, contacts, or SMS

## Account deletion

No accounts. In the listing, state that users delete list content in the app and can remove a list from their home screen.
