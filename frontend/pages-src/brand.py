# Shared DashTick brand snippets (used by the page generators)
WM = ('<span class="wm-d">Dash</span><span class="wm-t">T<span class="wm-i"><span class="wm-ic">i</span>'
      '<svg viewBox="0 0 10 8" aria-hidden="true"><path d="M1.2 4.3l2.4 2.4L8.8 1.3"/></svg></span>ck</span>')
WM_CSS = (".wm{font-family:var(--fh);letter-spacing:-.025em;line-height:1;white-space:nowrap}"
          ".wm-d{color:var(--ink)}.wm-t{color:var(--acc)}"
          ".wm-i{position:relative;display:inline-block;line-height:1}"
          ".wm-ic{display:inline-block;clip-path:inset(.28em -.2em -.4em -.2em)}"
          ".wm-i svg{position:absolute;left:50%;top:.03em;width:.42em;height:.34em;transform:translateX(-44%);overflow:visible;fill:none;stroke:currentColor;stroke-width:2.5;stroke-linecap:round;stroke-linejoin:round}")
def icon(cls='mark', gid='dtg'):
    return (f'<svg class="{cls}" viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="{gid}" x1="0" y1="0" x2="1" y2="1">'
            '<stop offset="0" stop-color="#f7a062"/><stop offset="1" stop-color="#df4a24"/></linearGradient></defs>'
            f'<rect width="48" height="48" rx="13" fill="url(#{gid})"/><path d="M9.5 25h7.5" stroke="#fff" stroke-width="4.6" stroke-linecap="round"/>'
            '<path d="M21.5 24.6l5.2 5.4 11.8-12.6" fill="none" stroke="#fff" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/></svg>')
ICON_FILE = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
             '<stop offset="0" stop-color="#f7a062"/><stop offset="1" stop-color="#df4a24"/></linearGradient></defs>'
             '<rect width="48" height="48" rx="13" fill="url(#g)"/><path d="M9.5 25h7.5" stroke="#fff" stroke-width="4.6" stroke-linecap="round"/>'
             '<path d="M21.5 24.6l5.2 5.4 11.8-12.6" fill="none" stroke="#fff" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/></svg>')
FAVICON_DATA = "data:image/svg+xml," + ICON_FILE.replace('#', '%23').replace('"', "'")
# Guides: slug, short title (for links), one-line blurb
GUIDES = [
 ('shared-checklist-app', 'Shared checklist app (free, no account)', 'One collaborative checklist for anything, shared by link.'),
 ('ai-checklist', 'AI checklist maker', 'Let AI suggest what is missing, sort sections and read a photo of a list.'),
 ('voice-checklist', 'Voice checklist app', 'Say “we packed the chargers” and it ticks them off.'),
 ('easy-checklist-maker', 'Easy checklist maker', 'A checklist in ten seconds: no sign-up, nothing to install.'),
 ('free-shared-grocery-list-app', 'Free shared grocery list app (no account)', 'Share one link; everyone edits the same list live.'),
 ('grocery-list-app-for-couples', 'Grocery list app for couples', 'One list for two, without one more login.'),
 ('voice-grocery-list', 'Voice grocery list', 'Say “add milk, we got the bread” and it updates.'),
 ('shared-packing-list', 'Shared packing list', 'A trip checklist the whole group can tick off.'),
 ('anylist-alternative', 'AnyList, OurGroceries & Bring! alternatives', 'An honest comparison, including when they’re better.'),
 ('thanksgiving-shopping-list', 'Thanksgiving shopping list', 'A by-dish template you can copy and share.'),
 ('christmas-shopping-list', 'Christmas shopping list', 'Gift tracker plus a holiday dinner list.'),
 ('whatsapp-list-reminders', 'WhatsApp reminders for list items', 'Get a WhatsApp nudge for any item at a set time.'),
 ('potluck-signup-list', 'Potluck signup list', 'A shared sign-up sheet where guests add their name to a dish.'),
 ('shared-costco-list', 'Shared Costco list', 'One warehouse list the whole household adds to during the week.'),
 ('baby-registry-checklist', 'Baby registry checklist', 'Baby essentials by category, with safety notes, shared with your partner.'),
]
