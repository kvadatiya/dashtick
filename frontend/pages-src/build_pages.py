# Builds frontend/pages/<slug>/index.html (with __SITE_URL__ placeholders) + the sitemap. Run before deploy_frontend.sh (it calls this).
import json, html, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__)); FE = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from brand import WM, WM_CSS, icon, GUIDES
from content import PAGES
LASTMOD = '2026-11-27'
CSS = """:root{--bg:#f6f3ee;--bg2:#efe9e0;--card:#fff;--ink:#1e1b17;--ink2:#4a443c;--mute:#857d72;--line:#e9e3d9;--acc:#e4572e;--accsoft:#fdebe3;--accink:#b8441d;--sh1:0 1px 2px rgba(40,30,20,.05),0 2px 10px -4px rgba(40,30,20,.08);--fh:"Bricolage Grotesque",ui-sans-serif,system-ui,sans-serif}
:root[data-theme=dark]{color-scheme:dark;--bg:#131110;--bg2:#1c1a17;--card:#1f1c19;--ink:#f3eee6;--ink2:#cfc7bb;--mute:#9a9286;--line:#2f2b26;--acc:#ff6a40;--accsoft:#3a2219;--accink:#ff8c66;--sh1:0 1px 2px rgba(0,0,0,.3)}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){color-scheme:dark;--bg:#131110;--bg2:#1c1a17;--card:#1f1c19;--ink:#f3eee6;--ink2:#cfc7bb;--mute:#9a9286;--line:#2f2b26;--acc:#ff6a40;--accsoft:#3a2219;--accink:#ff8c66;--sh1:0 1px 2px rgba(0,0,0,.3)}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink2);font:16px/1.65 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.wrap{max-width:720px;margin:0 auto;padding:18px 18px 60px}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:22px}
.logo{display:flex;align-items:center;gap:10px;text-decoration:none}.logo .mark{width:36px;height:36px;border-radius:11px}
.logo .wm{font-size:24px;font-weight:760}
.hcta{background:var(--ink);color:var(--bg);text-decoration:none;font-weight:700;font-size:14px;padding:9px 14px;border-radius:12px;white-space:nowrap}
nav.crumb{font-size:13px;color:var(--mute);margin-bottom:8px}nav.crumb a{color:inherit}
h1{font-family:var(--fh);color:var(--ink);font-size:clamp(28px,6.4vw,40px);line-height:1.1;letter-spacing:-.025em;margin:0 0 14px;font-weight:760}
h2{font-family:var(--fh);color:var(--ink);font-size:23px;letter-spacing:-.015em;margin:34px 0 10px;line-height:1.2;font-weight:720}
h3{font-family:var(--fh);color:var(--ink);font-size:18px;margin:22px 0 6px;font-weight:700}
.lead{font-size:18px;color:var(--ink);line-height:1.55;margin:0 0 18px}
a{color:var(--accink)}b{color:var(--ink)}
ul,ol{padding-left:22px}li{margin:5px 0}
.btn,.bigcta{display:inline-block;background:var(--acc);color:#fff!important;text-decoration:none;font-weight:750;border-radius:14px;padding:13px 20px;font-size:16px;box-shadow:0 8px 20px -10px rgba(228,87,46,.7)}
.bigcta{display:block;text-align:center;font-size:17px;padding:16px;margin:4px 0 8px}
.note{font-size:13.5px;color:var(--mute);margin:0 0 6px}
.cmpw{overflow-x:auto;-webkit-overflow-scrolling:touch;border-radius:16px;margin:12px 0}
.cmp{width:100%;min-width:560px;border-collapse:separate;border-spacing:0;font-size:13.5px;background:var(--card);box-shadow:var(--sh1)}
.cmp th,.cmp td{padding:10px;text-align:left;vertical-align:top;border-bottom:1px solid var(--line);line-height:1.4}
.cmp thead th{background:var(--bg2);color:var(--ink);font-family:var(--fh)}.cmp tbody th{color:var(--ink);font-weight:650}
.cmp td.us{background:color-mix(in srgb,var(--accsoft) 55%,transparent);color:var(--ink);font-weight:600}
.src{font-size:12.5px;color:var(--mute);line-height:1.55}.src a{color:inherit}
.faq details{background:var(--card);border-radius:14px;box-shadow:var(--sh1);padding:2px 16px;margin:8px 0}
.faq summary{cursor:pointer;font-weight:650;color:var(--ink);padding:12px 0}
.faq details p{margin:0 0 12px}
.any{background:var(--accsoft);border-radius:16px;padding:14px 16px;margin:28px 0 0;color:var(--ink)}.any p{margin:0}
.rel{display:grid;gap:8px;margin-top:10px}.rel a{display:block;background:var(--card);border-radius:14px;box-shadow:var(--sh1);padding:12px 14px;text-decoration:none;color:var(--ink);font-weight:650}
.rel a small{display:block;color:var(--mute);font-weight:500;font-size:13px}
footer{margin-top:40px;font-size:13px;color:var(--mute);text-align:center}footer a{color:inherit}
@media print{header .hcta,.bigcta,.btn,.rel,footer{display:none}body{background:#fff}}
""" + WM_CSS

CK = ('shared-checklist-app', 'ai-checklist', 'voice-checklist', 'easy-checklist-maker')
ANY = ('<aside class="any"><p><b>DashTick works for any checklist</b>, not just this one: packing, chores, to-dos, parties, moving, baby supplies, holidays and work. '
       'See the <a href="/shared-checklist-app/">shared checklist app</a>, <a href="/ai-checklist/">AI checklist maker</a>, '
       '<a href="/voice-checklist/">voice checklist</a> and <a href="/easy-checklist-maker/">easy checklist maker</a> guides.</p></aside>')
def esc(x): return html.escape(x, quote=True)
def strip(x): return re.sub(r'<[^>]+>', '', x)

def page(slug, P):
    url = f'__SITE_URL__/{slug}/'
    faq_ld = {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
        {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in P['faq']]}
    app_ld = {"@context": "https://schema.org", "@type": "WebApplication", "name": "DashTick", "url": "__SITE_URL__/",
              "applicationCategory": "UtilitiesApplication", "operatingSystem": "Any (web browser)", "isAccessibleForFree": True,
              "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"}, "image": "__SITE_URL__/og-image.jpg"}
    art_ld = {"@context": "https://schema.org", "@type": "Article", "headline": P['h1'], "description": P['desc'], "url": url,
              "dateModified": P.get("modified", LASTMOD), "datePublished": LASTMOD, "image": "__SITE_URL__/og-image.jpg",
              "author": {"@type": "Person", "name": "Kapil Adatiya"}, "publisher": {"@type": "Organization", "name": "DashTick", "logo": {"@type": "ImageObject", "url": "__SITE_URL__/icon-512.png"}}}
    bc_ld = {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": 1, "name": "DashTick", "item": "__SITE_URL__/"},
        {"@type": "ListItem", "position": 2, "name": strip(P['h1']), "item": url}]}
    ld = ''.join(f'<script type="application/ld+json">{json.dumps(x, ensure_ascii=False)}</script>' for x in (app_ld, art_ld, faq_ld, bc_ld))
    faq = ''.join(f'<details><summary>{esc(q)}</summary><p>{esc(a)}</p></details>' for q, a in P['faq'])
    # December priority (Dec 3 2026): the Christmas shopping list guide goes first in "More guides" on every other guide.
    order = sorted(GUIDES, key=lambda g: 0 if g[0] == 'christmas-shopping-list' else 1)
    rel = ''.join(f'<a href="/{g}/">{esc(t)}<small>{esc(d)}</small></a>' for g, t, d in order if g != slug)
    start = f'/?start={P["start"]}'
    return f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>{esc(P['title'])}</title><meta name="description" content="{esc(P['desc'])}">
<link rel="canonical" href="{url}">
<meta property="og:type" content="article"><meta property="og:site_name" content="DashTick"><meta property="og:title" content="{esc(P['title'])}">
<meta property="og:description" content="{esc(P['desc'])}"><meta property="og:url" content="{url}"><meta property="og:image" content="__SITE_URL__/og-image.jpg">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#f6f3ee" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#131110" media="(prefers-color-scheme: dark)">
<link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" type="image/png" sizes="48x48" href="/favicon-48.png"><link rel="icon" type="image/png" sizes="96x96" href="/favicon-96.png"><link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="manifest" href="/manifest.webmanifest">
<script>(function(){{var m=document.cookie.match(/(?:^|; )tl_theme=(light|dark)(?:;|$)/),t=m?m[1]:"";try{{t=t||localStorage.getItem("tl_theme")||""}}catch(e){{}}if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}})();</script>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600..800&display=swap">
<style>{CSS}</style>{ld}</head>
<body><div class="wrap">
<header><a class="logo" href="/" aria-label="DashTick home">{icon('mark', 'dtg')}<span class="wm">{WM}</span></a><a class="hcta" href="{start}">Start a checklist</a></header>
<nav class="crumb" aria-label="Breadcrumb"><a href="/">DashTick</a> › {esc(strip(P['h1']))}</nav>
<main><article>
<h1>{P['h1']}</h1>
<p class="lead">{P['lead']}</p>
{("<p class=\"note\">" + P['note'] + "</p>") if P.get('note') else ""}
<a class="bigcta" href="{start}">{esc(P['start_label'])} →</a>
<p class="note">Free · no sign-up · works on any phone or computer</p>
{P['body']}
{ANY if slug not in CK else ""}
<h2>Questions</h2><div class="faq">{faq}</div>
<h2>Try it</h2><a class="bigcta" href="{start}">{esc(P['start_label'])} →</a>
<h2>More guides</h2><div class="rel">{rel}</div>
</article></main>
<footer><a href="/">DashTick</a> · free shared checklist you can talk to · any checklist · made by <a href="https://www.bykapil.com/games">bykapil.com</a> · updated {P.get('modified', LASTMOD)}</footer>
</div><!--ANALYTICS--></body></html>
'''

def build():
    out = os.path.join(FE, 'pages'); os.makedirs(out, exist_ok=True)
    assert sorted(g for g, _, _ in GUIDES) == sorted(PAGES), 'GUIDES/PAGES mismatch'
    words = {}
    for slug in [g for g, _, _ in GUIDES]:
        P = PAGES[slug]
        os.makedirs(os.path.join(out, slug), exist_ok=True)
        h = page(slug, P); open(os.path.join(out, slug, 'index.html'), 'w').write(h)
        words[slug] = len(strip(P['lead'] + P['body'] + ' '.join(q + ' ' + a for q, a in P['faq'])).split())
    sm = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
          f'  <url><loc>__SITE_URL__/</loc><lastmod>{LASTMOD}</lastmod><changefreq>weekly</changefreq><priority>1.0</priority></url>']
    # /how-to (Dec 9, 2026): homepage content below the ready-made checklist templates moved here
    sm.append('  <url><loc>__SITE_URL__/how-to</loc><lastmod>2026-12-10</lastmod><changefreq>monthly</changefreq><priority>0.6</priority></url>')
    sm.append('  <url><loc>__SITE_URL__/privacy/</loc><lastmod>2026-12-31</lastmod><changefreq>yearly</changefreq><priority>0.3</priority></url>')
    sm += [f'  <url><loc>__SITE_URL__/{s}/</loc><lastmod>{PAGES[s].get("modified", LASTMOD)}</lastmod><changefreq>monthly</changefreq><priority>0.8</priority></url>' for s in [g for g, _, _ in GUIDES]]
    sm.append('</urlset>'); open(os.path.join(FE, 'sitemap.xml'), 'w').write('\n'.join(sm) + '\n')
    print('pages', len(PAGES), words)


if __name__ == '__main__':
    build()
