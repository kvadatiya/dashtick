#!/usr/bin/env python3
"""Build the static DashTick site into site-out/."""
import html
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
FE = ROOT / "frontend"
OUT = ROOT / "site-out"


sys.path.insert(0, str(ROOT / "scripts"))
sys.dont_write_bytecode = True
from settings import load_env


def build():
    load_env()
    api = os.environ.get("API_URL", "http://localhost:3000").rstrip("/")
    host = os.environ.get("SITE_HOST") or "localhost:8000"
    parsed = urlsplit(api)
    if parsed.scheme not in ("http", "https") or not parsed.netloc or any(c in api for c in "<>\"' \n"):
        raise SystemExit("API_URL must be an absolute http(s) URL.")
    if not re.fullmatch(r"[A-Za-z0-9.-]+(?::[0-9]+)?", host):
        raise SystemExit("SITE_HOST must be a hostname, optionally with a port, without a scheme or path.")
    local = host.split(":")[0] in ("localhost", "127.0.0.1")
    site = ("http://" if local else "https://") + host

    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")
    for name in ("build_pages.py", "build_i18n.py", "build_404.py", "build_privacy.py"):
        subprocess.run([sys.executable, str(FE / "pages-src" / name)], check=True, env=env, stdout=subprocess.DEVNULL)

    analytics = os.environ.get("ANALYTICS_SCRIPT_URL", "").strip()
    analytics_tag = ""
    if analytics:
        if urlsplit(analytics).scheme != "https":
            raise SystemExit("ANALYTICS_SCRIPT_URL must be an https URL.")
        analytics_tag = '<script src="' + html.escape(analytics, quote=True) + '" defer></' + 'script>'

    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir()

    def render(src, dest):
        text = src.read_text(encoding="utf-8")
        text = text.replace("__API_URL__", api).replace("__SITE_URL__", site).replace("<!--ANALYTICS-->", analytics_tag)
        target = OUT / dest
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")

    render(FE / "index.html", "index.html")
    render(FE / "404.html", "404.html")
    render(FE / "howto" / "index.html", "how-to")
    render(FE / "robots.txt", "robots.txt")
    render(FE / "sitemap.xml", "sitemap.xml")
    privacy = FE / "pages" / "privacy" / "index.html"
    if privacy.is_file():
        render(privacy, Path("privacy") / "index.html")
    well = FE / ".well-known"
    if well.is_dir():
        dest = OUT / ".well-known"
        dest.mkdir(exist_ok=True)
        for p in well.iterdir():
            if p.is_file():
                shutil.copy2(p, dest / p.name)
    for page in sorted((FE / "pages").glob("*/index.html")):
        render(page, Path(page.parent.name) / "index.html")
    for p in FE.iterdir():
        if p.is_file() and (p.suffix in (".png", ".svg", ".ico", ".jpg") or p.name == "manifest.webmanifest"):
            shutil.copy2(p, OUT / p.name)

    import json
    slugs = json.loads((ROOT / "edge" / "pages-slugs.json").read_text())
    source = (ROOT / "edge" / "pages.js").read_text()
    redirect_hosts = [x.strip().lower() for x in os.environ.get("REDIRECT_HOSTS", "").split(",") if x.strip()]
    for h in redirect_hosts:
        if not re.fullmatch(r"[a-z0-9.-]+", h):
            raise SystemExit(f"Invalid REDIRECT_HOSTS entry: {h}")
    source = re.sub(r"var OLD = .*?;", lambda m: "var OLD = " + json.dumps({h: 1 for h in redirect_hosts}) + ";", source, count=1)
    source = re.sub(r"var NEW = .*?;", lambda m: "var NEW = " + json.dumps(site) + ";", source, count=1)
    source = re.sub(r"var PAGES = .*?;", lambda m: "var PAGES = " + json.dumps({s: 1 for s in slugs}) + ";", source, count=1)
    # Keep the rendered edge function outside the public S3 upload directory.
    edge_out = ROOT / "edge-out"
    edge_out.mkdir(exist_ok=True)
    (edge_out / "pages.js").write_text(source)
    print(f"Built {len(slugs)} guide/language pages and the app in site-out/ ({site})")


if __name__ == "__main__":
    build()
