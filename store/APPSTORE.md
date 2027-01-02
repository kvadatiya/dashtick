# App Store listing draft — DashTick

**Name:** DashTick  
**Subtitle (30 characters max):** AI checklist you can talk to  
**Bundle id:** `app.dashtick`  
**SKU:** `dashtick-ios`  
**Primary category:** Productivity  
**Secondary category:** Lifestyle  
**Privacy policy:** https://dashtick.app/privacy/  
**Support URL:** https://dashtick.app/how-to  
**Marketing URL:** https://dashtick.app/

## What’s new in 1.1

DashTick 1.1 gives the iPhone and iPad apps a new home screen: search, the next reminder, list progress, templates, and archive. The microphone on Home starts a new list from what you say. Reminders in the app are notifications on this device, and DashTick asks before turning them on. The website still offers WhatsApp reminders, and its home lists now show the same progress bar.

## Promotional text

Share one list link. Tap and speak “add milk, eggs and bread.” Everyone ticks off the same checklist. No account.

## Description

DashTick is a free AI checklist and shared grocery list you can talk to. No account. Start a list, share one link, and everyone ticks off the same items live.

Create any checklist: groceries, packing, chores, to-dos, parties, moving, baby supplies, holidays. Ready-made templates get you started in one tap.

Talk to your list. Tap the microphone and say “add milk, eggs and bread.” DashTick splits that into items. Say “we got the bread” to strike it through. Prefer to type? The add field is always there.

Share a list with the iOS share sheet. Anyone with the link can edit — partner, roommate, or travel group — in the app or at dashtick.app. Changes sync in seconds.

Also in the app:
- Tick items with a clear strike-through
- Edit, delete, undo, and clear done items
- Automatic store sections
- AI suggestions, text import, and photo import
- Light, dark, or system theme
- Recent lists on the home screen
- Offline copy of lists you already opened, with sync when you reconnect

DashTick is free. Voice is optional. List links are the key: share them only with people who should see the list.

## Keywords (100 characters max)

checklist,grocery,voice,shared list,AI list,packing,todo,shopping,family,sync

## Screenshots

Capture from the iOS workflow artifact `dashtick-ios-screenshots`:

- 6.9" iPhone (1320×2868): home, list, speak, share
- 6.5" iPhone (1284×2778): home, list, speak, share
- 13" iPad (2064×2752 or 2048×2732): home, list, speak, share

App Store Connect wants the 6.9" iPhone set, the 6.5" set if that slot is shown, and the 13" iPad set because the app targets iPad.

## Age rating

Answer **None** for violence, sexual content, profanity, horror, drugs, gambling, contests, and unrestricted web access.

- User-generated content: **Yes** — people with a list link can edit list text. There is no public feed, chat, or profiles.
- Age rating result expected: **4+**
- Made for Kids: **No**

## App Privacy (nutrition label)

These answers match `store/DATA_SAFETY.md` and the privacy policy.

**Privacy Policy URL:** https://dashtick.app/privacy/

**Data used to track you:** No. DashTick does not track users across apps or websites.

**Data linked to you:** No. There is no account. A list is reached by its link, not by a user identity.

**Data not linked to you:**

| Data type | Collected | Purpose | Optional |
| --- | --- | --- | --- |
| Other User Content (list titles and items) | Yes | App Functionality | Lists are the product |
| Audio Data (voice while Speak is held) | Yes | App Functionality | Yes |
| Photos or Videos (only if you import a photo of a list) | Yes | App Functionality | Yes |
| Device ID (anonymous client id on this device) | Yes | App Functionality | No |

Not collected in the iOS app: name, email, phone number, precise location, contacts, browsing history, purchases, advertising data.

**Change in 1.1:** the iOS app no longer asks for a WhatsApp number. Reminders are local notifications scheduled on the device. The website still uses WhatsApp reminders, and that web flow still sends a phone number through WasenderAPI.

**Third parties:** list text and optional voice or photos are processed by OpenAI to run AI features. Hosting is Amazon Web Services. The iOS app does not send reminder phone numbers to WasenderAPI. Data is not sold and is not used for advertising.

**Notifications:** used only after the user sets a reminder and allows notifications.

**Microphone:** used only while the user taps or holds Speak.  
**Camera / Photos:** used only if the user imports a photo of a list.

## Export compliance

`ITSAppUsesNonExemptEncryption` is false. The app uses only HTTPS provided by iOS.

## Review notes

DashTick has no login. To review sharing, create a list, tap Share, and open the link in Safari. Voice is optional: tap the orange microphone and say “add milk, eggs and bread,” or type items instead. Microphone permission is requested only when Speak is used.
