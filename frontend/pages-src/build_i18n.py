#!/usr/bin/env python3
"""DashTick i18n build (Dec 3 2026).

Driven by frontend/i18n/config.json + frontend/i18n/locales/<code>.json. Adding a language = add it to config.json
and create its locale file. Produces:
  1. frontend/pages/<code>/index.html      static landing pages (/de/, /nl/, /fr/, /it/)  [__SITE_URL__ placeholders]
  2. hreflang alternates + x-default on those pages and on the English /shared-checklist-app/ page
  3. a small language link row on /shared-checklist-app/ and on each translated page
  4. sitemap.xml entries (with xhtml:link hreflang alternates) for the translated pages
  5. edge/pages-slugs.json                  the CloudFront function PAGES allowlist (guides + translated slugs)
  6. the app UI dictionary embedded in frontend/index.html between <!--I18N-START--> / <!--I18N-END-->
Run after build_pages.py, or run build.py to build the whole site.
"""
import json, os, re, sys, html
HERE = os.path.dirname(os.path.abspath(__file__)); FE = os.path.dirname(HERE); APP = os.path.dirname(FE)
sys.path.insert(0, HERE)
from brand import WM, icon, GUIDES
import build_pages as bp

I18N = os.path.join(FE, 'i18n')
CFG = json.load(open(os.path.join(I18N, 'config.json'), encoding='utf-8'))
LOCALES = {l['code']: l for l in CFG['locales']}
MODIFIED = '2026-12-03'

def loc_data(code):
    p = os.path.join(I18N, 'locales', code + '.json')
    return json.load(open(p, encoding='utf-8')) if os.path.exists(p) else {}

def esc(x): return html.escape(x, quote=True)

def hreflang_links():
    out = []
    for l in CFG['locales']:
        out.append(f'<link rel="alternate" hreflang="{l["hreflang"]}" href="__SITE_URL__{l["path"]}">')
    out.append(f'<link rel="alternate" hreflang="x-default" href="__SITE_URL__{CFG["english_landing"]}">')
    return ''.join(out)

LANG_CSS = ('.langs{display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center;font-size:13.5px;color:var(--mute);margin:26px 0 0}'
            '.langs a{color:var(--accink);text-decoration:none;padding:3px 9px;border-radius:999px;background:var(--card);box-shadow:var(--sh1)}'
            '.langs a[aria-current=page]{background:var(--accsoft);font-weight:700}')

def lang_row(label, current_code):
    parts = []
    for l in CFG['locales']:
        cur = ' aria-current="page"' if l['code'] == current_code else ''
        parts.append(f'<a href="{l["path"]}" hreflang="{l["hreflang"]}" lang="{l["hreflang"]}"{cur}>{esc(l["native_name"])}</a>')
    return f'<nav class="langs" aria-label="{esc(label)}"><span>{esc(label)}</span>' + ''.join(parts) + '</nav>'

def landing_page(code):
    L = LOCALES[code]; D = loc_data(code)['landing']
    url = f'__SITE_URL__{L["path"]}'
    faq_ld = {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
        {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in D['faq']]}
    app_ld = {"@context": "https://schema.org", "@type": "WebApplication", "name": "DashTick", "url": "__SITE_URL__/",
              "applicationCategory": "UtilitiesApplication", "operatingSystem": "Any (web browser)", "isAccessibleForFree": True,
              "inLanguage": [l['hreflang'] for l in CFG['locales']],
              "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"}, "image": "__SITE_URL__/og-image.jpg"}
    bc_ld = {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": 1, "name": "DashTick", "item": "__SITE_URL__/"},
        {"@type": "ListItem", "position": 2, "name": D['h1'], "item": url}]}
    ld = ''.join(f'<script type="application/ld+json">{json.dumps(x, ensure_ascii=False)}</script>' for x in (app_ld, faq_ld, bc_ld))
    faq = ''.join(f'<details><summary>{esc(q)}</summary><p>{esc(a)}</p></details>' for q, a in D['faq'])
    order = sorted(GUIDES, key=lambda g: 0 if g[0] == 'christmas-shopping-list' else 1)
    rel = ''.join(f'<a href="/{g}/" hreflang="en" lang="en">{esc(t)}<small>{esc(d)}</small></a>' for g, t, d in order)
    # App link carries the language so the app UI opens in this language.
    start = f'/?lang={code}'
    return f'''<!doctype html>
<html lang="{L['hreflang']}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>{esc(D['title'])}</title><meta name="description" content="{esc(D['desc'])}">
<link rel="canonical" href="{url}">
{hreflang_links()}
<meta property="og:type" content="website"><meta property="og:site_name" content="DashTick"><meta property="og:title" content="{esc(D['title'])}">
<meta property="og:description" content="{esc(D['desc'])}"><meta property="og:url" content="{url}"><meta property="og:image" content="__SITE_URL__/og-image.jpg">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#f6f3ee" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#131110" media="(prefers-color-scheme: dark)">
<link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" type="image/png" sizes="48x48" href="/favicon-48.png"><link rel="icon" type="image/png" sizes="96x96" href="/favicon-96.png"><link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<script>(function(){{var m=document.cookie.match(/(?:^|; )tl_theme=(light|dark)(?:;|$)/),t=m?m[1]:"";try{{t=t||localStorage.getItem("tl_theme")||""}}catch(e){{}}if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}})();</script>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600..800&display=swap">
<style>{bp.CSS}{LANG_CSS}</style>{ld}</head>
<body><div class="wrap">
<header><a class="logo" href="/" aria-label="DashTick home">{icon('mark', 'dtg')}<span class="wm">{WM}</span></a><a class="hcta" href="{start}">{esc(D['cta'])}</a></header>
<nav class="crumb" aria-label="Breadcrumb"><a href="/">DashTick</a> › {esc(D['h1'])}</nav>
<main><article>
<h1>{esc(D['h1'])}</h1>
<p class="lead">{D['lead']}</p>
<a class="bigcta" href="{start}">{esc(D['cta'])} →</a>
<p class="note">{esc(D['note'])}</p>
{D['body']}
<h2>{esc(D['faq_heading'])}</h2><div class="faq">{faq}</div>
<h2>{esc(D['try_heading'])}</h2><a class="bigcta" href="{start}">{esc(D['cta'])} →</a>
{lang_row(D['lang_row_label'], code)}
<h2>{esc(D['more_heading'])}</h2><div class="rel">{rel}</div>
</article></main>
<footer><a href="/">DashTick</a> · {esc(D['footer'])} <a href="https://www.bykapil.com/games">bykapil.com</a> · {esc(D['updated'])} {MODIFIED}</footer>
</div><!--ANALYTICS--></body></html>
'''

def patch_english_shared_page():
    """Add hreflang + language row to the English /shared-checklist-app/ page (idempotent)."""
    p = os.path.join(FE, 'pages', 'shared-checklist-app', 'index.html')
    s = open(p, encoding='utf-8').read()
    s = re.sub(r'\n?<link rel="alternate" hreflang="[^"]*" href="[^"]*">', '', s)
    s = re.sub(r'\n?<nav class="langs".*?</nav>', '', s, flags=re.S)
    s = s.replace(LANG_CSS, '')
    s = s.replace('<link rel="canonical" href="__SITE_URL__/shared-checklist-app/">',
                  '<link rel="canonical" href="__SITE_URL__/shared-checklist-app/">\n' + hreflang_links(), 1)
    s = s.replace('</style>', LANG_CSS + '</style>', 1)
    row = lang_row('Languages:', 'en')
    m = re.search(r'<h2>More guides</h2>', s); assert m
    s = s[:m.start()] + row + '\n' + s[m.start():]
    open(p, 'w', encoding='utf-8').write(s)

def sitemap():
    p = os.path.join(FE, 'sitemap.xml')
    s = open(p, encoding='utf-8').read()
    codes = '|'.join(re.escape(l['path'].strip('/')) for l in CFG['locales'] if l.get('landing'))
    s = re.sub(r'\n?  <url><loc>__SITE_URL__/(?:' + codes + r')/</loc>.*?</url>', '', s, flags=re.S)
    s = s.replace(' xmlns:xhtml="http://www.w3.org/1999/xhtml"', '')
    s = s.replace('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
                  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">', 1)
    # remove previous alternate blocks inside entries, then add to English shared page
    s = re.sub(r'\n?    <xhtml:link rel="alternate" hreflang="[^"]*" href="[^"]*"/>', '', s)
    alts = ''.join(f'\n    <xhtml:link rel="alternate" hreflang="{l["hreflang"]}" href="__SITE_URL__{l["path"]}"/>' for l in CFG['locales'])
    alts += f'\n    <xhtml:link rel="alternate" hreflang="x-default" href="__SITE_URL__{CFG["english_landing"]}"/>'
    en = f'  <url><loc>__SITE_URL__{CFG["english_landing"]}</loc>'
    i = s.find(en); assert i >= 0
    j = s.find('</url>', i)
    s = s[:j] + alts + '\n  ' + s[j:]
    add = ''
    for l in CFG['locales']:
        if not l.get('landing'): continue
        add += f'  <url><loc>__SITE_URL__{l["path"]}</loc><lastmod>{MODIFIED}</lastmod><changefreq>monthly</changefreq><priority>0.7</priority>{alts}\n  </url>\n'
    s = s.replace('</urlset>', add + '</urlset>', 1)
    open(p, 'w', encoding='utf-8').write(s)

def cf_slugs():
    slugs = [g for g, _, _ in GUIDES]
    for l in CFG['locales']:
        if l.get('landing'):
            slugs.append(l['path'].strip('/'))
    for x in CFG.get('extra_page_slugs', []):
        if x not in slugs: slugs.append(x)
    out = os.path.join(APP, 'edge', 'pages-slugs.json')
    json.dump(sorted(slugs), open(out, 'w'), indent=1)
    return slugs

def app_dictionary():
    """Embed UI dictionaries (locale ui sections) into frontend/index.html."""
    p = os.path.join(FE, 'index.html')
    s = open(p, encoding='utf-8').read()
    if '<!--I18N-START-->' not in s:
        return False
    data = {"langs": [{"code": l['code'], "name": l['native_name']} for l in CFG['locales']],
            "key": CFG['storage_key'], "param": CFG['url_param'], "dict": {}}
    for l in CFG['locales']:
        ui = loc_data(l['code']).get('ui')
        if ui: data['dict'][l['code']] = ui
    blob = json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
    s = re.sub(r'<!--I18N-START-->.*?<!--I18N-END-->', lambda m: '<!--I18N-START--><script>window.DT_I18N=' + blob + ';</script><!--I18N-END-->', s, flags=re.S)
    open(p, 'w', encoding='utf-8').write(s)
    return True

def main():
    out = os.path.join(FE, 'pages')
    built = []
    for l in CFG['locales']:
        if not l.get('landing'): continue
        d = os.path.join(out, l['path'].strip('/')); os.makedirs(d, exist_ok=True)
        open(os.path.join(d, 'index.html'), 'w', encoding='utf-8').write(landing_page(l['code']))
        built.append(l['path'])
    patch_english_shared_page()
    sitemap()
    slugs = cf_slugs()
    emb = app_dictionary()
    print('i18n: landing pages', built, '| cf slugs', len(slugs), '| app dict embedded', emb)

if __name__ == '__main__':
    main()
