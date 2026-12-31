#!/usr/bin/env python3
"""Builds frontend/404.html (served by CloudFront with HTTP 404 for missing paths). noindex, links to home + guides."""
import os, sys, html
HERE = os.path.dirname(os.path.abspath(__file__)); FE = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from brand import WM, icon, GUIDES
import build_pages as bp

def esc(x): return html.escape(x, quote=True)

def main():
    order = sorted(GUIDES, key=lambda g: 0 if g[0] == 'christmas-shopping-list' else 1)
    rel = ''.join(f'<a href="/{g}/">{esc(t)}<small>{esc(d)}</small></a>' for g, t, d in order)
    h = f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Page not found | DashTick</title><meta name="robots" content="noindex,follow">
<meta name="theme-color" content="#f6f3ee" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#131110" media="(prefers-color-scheme: dark)">
<script>(function(){{var m=document.cookie.match(/(?:^|; )tl_theme=(light|dark)(?:;|$)/),t=m?m[1]:"";try{{t=t||localStorage.getItem("tl_theme")||""}}catch(e){{}}if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}})();</script>
<style>{bp.CSS}.code{{font-family:var(--fh);font-size:15px;font-weight:700;color:var(--accink);letter-spacing:.08em;text-transform:uppercase;margin:0 0 6px}}</style></head>
<body><div class="wrap">
<header><a class="logo" href="/" aria-label="DashTick home">{icon('mark', 'dtg')}<span class="wm">{WM}</span></a><a class="hcta" href="/">Start a checklist</a></header>
<main><article>
<p class="code">Error 404</p>
<h1>Sorry, we couldn’t find that page</h1>
<p class="lead">The link may be mistyped, or the page may have moved. If you were opening a shared list, check that the whole link was copied: a list link looks like <b>dashtick.app/?l=…</b> and ends with a 12-character code.</p>
<a class="bigcta" href="/">Go to the DashTick home page →</a>
<h2>Guides</h2><div class="rel">{rel}</div>
</article></main>
<footer><a href="/">DashTick</a> · free shared checklist you can talk to · any checklist · made by <a href="https://www.bykapil.com/games">bykapil.com</a></footer>
</div></body></html>
'''
    open(os.path.join(FE, '404.html'), 'w', encoding='utf-8').write(h)
    print('404 page built')

if __name__ == '__main__':
    main()
