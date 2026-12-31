#!/usr/bin/env python3
"""Builds frontend/pages/privacy/index.html — public privacy policy for the website and app stores."""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
FE = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from brand import WM, WM_CSS, icon
import build_pages as bp

UPDATED = '2026-12-31'

BODY = r'''
<p class="lead">DashTick is a free shared checklist. There are no accounts. This page explains what the website and the Android and iOS apps store, why, and how to delete it.</p>

<h2>Who we are</h2>
<p>DashTick is made by Kapil Adatiya (<a href="https://www.bykapil.com">bykapil.com</a>). The product lives at <a href="https://dashtick.app/">dashtick.app</a>. Questions about this policy: open an issue on the <a href="https://github.com/kvadatiya/dashtick">DashTick GitHub repository</a> or use the contact details on bykapil.com.</p>

<h2>What DashTick stores</h2>
<ul>
<li><b>List contents.</b> Titles, emoji, items, quantities, notes, categories, and whether an item is checked off. Anyone who has the list link can read and edit that list. Treat the link like a key.</li>
<li><b>Anonymous client id.</b> A random id kept on your device so the activity bell can hide your own changes. It is not a name, email, or account.</li>
<li><b>Recent lists on this device.</b> The ids of lists you opened, stored in the browser or app on that device, so the home screen can show them again.</li>
<li><b>Theme and language.</b> Your light/dark/system choice and UI language, stored on the device.</li>
<li><b>Voice audio.</b> If you use the microphone, a short recording (up to 30 seconds) is sent to DashTick’s server, transcribed, and turned into list changes. DashTick does not keep a recording library. The audio is processed to fulfil that request and then discarded.</li>
<li><b>AI features.</b> Voice, “suggest items”, list import (text or photo), duplicate cleanup, and automatic sections send the relevant list text or image to an AI provider so the feature can run. Photos are used for that import and are not kept as a photo album.</li>
<li><b>Optional WhatsApp reminders.</b> If you turn on a reminder, DashTick stores the phone number you verify, a proof token on your device, and the reminder time, so a WhatsApp message can be sent. Reminders are off unless you set one.</li>
<li><b>Rate-limit and abuse counters.</b> Short-lived counters (for example by list or network address) so the free service cannot be flooded. These expire automatically.</li>
<li><b>Optional analytics.</b> If the site operator enables analytics, DashTick may count coarse events such as “list created”. Analytics are off unless configured.</li>
</ul>

<h2>What DashTick does not do</h2>
<ul>
<li>No sign-up, password, email address, or advertising profile.</li>
<li>No sale of personal data.</li>
<li>No contact list, location, or photo-library access. The microphone is used only while you tap or hold the speak button. The camera or photo picker is used only if you import a photo of a list.</li>
</ul>

<h2>The Android and iOS apps</h2>
<p>The apps bundle the same DashTick checklist and talk to the same server as the website. They also:</p>
<ul>
<li>Ask for microphone permission so you can say “add milk, eggs and bread”. You can refuse and still type.</li>
<li>Keep an offline copy of lists you opened, and send queued edits when the device is back online.</li>
<li>Open <b>https://dashtick.app</b> list links in the app when App Links / Universal Links are enabled.</li>
<li>Use the system share sheet when you share a list link.</li>
</ul>
<p>The apps do not load the remote website as a thin wrapper. The checklist screens ship inside the app.</p>

<h2>Who processes data</h2>
<ul>
<li><b>Amazon Web Services</b> hosts the website, API, and list database.</li>
<li><b>OpenAI</b> transcribes voice and helps parse list changes, suggestions, imports, and categories.</li>
<li><b>WasenderAPI</b> sends WhatsApp reminders when that optional feature is used.</li>
</ul>
<p>These providers process data only to run DashTick.</p>

<h2>How long data is kept</h2>
<p>Lists stay available to anyone with the link until items are deleted or the list is emptied. There is no user account to close. To remove a list from your home screen, use “Remove from my home”; other people who have the link keep the list. To delete items for everyone, delete them on the list. Reminder phone numbers are kept so reminders can be sent; remove the reminder to stop new messages. Rate-limit records expire on their own.</p>

<h2>Children</h2>
<p>DashTick is a general checklist and is not directed at children under 13. Do not put sensitive personal information on a shared list.</p>

<h2>Security</h2>
<p>Traffic uses HTTPS. List links are unguessable 12-character codes, but anyone you send the link to can edit the list. Do not post private lists in public.</p>

<h2>Changes</h2>
<p>If this policy changes, the updated date at the bottom of this page will change. Continued use of DashTick after an update means you accept the revised policy.</p>
'''


def main():
    out = os.path.join(FE, 'pages', 'privacy')
    os.makedirs(out, exist_ok=True)
    html = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Privacy policy | DashTick</title>
<meta name="description" content="How DashTick stores shared lists, voice recordings, and optional WhatsApp reminders. No accounts, no ads, no sale of personal data.">
<link rel="canonical" href="__SITE_URL__/privacy/">
<meta name="theme-color" content="#f6f3ee" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#131110" media="(prefers-color-scheme: dark)">
<link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<script>(function(){{var m=document.cookie.match(/(?:^|; )tl_theme=(light|dark)(?:;|$)/),t=m?m[1]:"";try{{t=t||localStorage.getItem("tl_theme")||""}}catch(e){{}}if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}})();</script>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600..800&display=swap">
<style>{bp.CSS}{WM_CSS}</style></head>
<body><div class="wrap">
<header><a class="logo" href="/" aria-label="DashTick home">{icon('mark', 'dtg')}<span class="wm">{WM}</span></a><a class="hcta" href="/">Start a checklist</a></header>
<nav class="crumb" aria-label="Breadcrumb"><a href="/">DashTick</a> › Privacy</nav>
<main><article>
<h1>Privacy policy</h1>
{BODY}
<p class="note">Last updated {UPDATED}.</p>
</article></main>
<footer><a href="/">DashTick</a> · <a href="/privacy/">Privacy</a> · made by <a href="https://www.bykapil.com/games">bykapil.com</a></footer>
</div></body></html>
'''
    open(os.path.join(out, 'index.html'), 'w', encoding='utf-8').write(html)
    print('privacy page built')


if __name__ == '__main__':
    main()
