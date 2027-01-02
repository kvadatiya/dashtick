#!/usr/bin/env python3
"""Assemble the Capacitor web bundle from the existing DashTick frontend.

The public website is unchanged except for the shared index.html (canonical
share links, path-style list ids, privacy footer). Native-only CSS/JS is
injected here so the apps ship the checklist locally instead of loading
https://dashtick.app in a WebView.
"""
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FE = ROOT / "frontend"
SITE_OUT = ROOT / "site-out"
WWW = ROOT / "mobile" / "www"
API = os.environ.get("API_URL", "https://puuasdnoe7.execute-api.us-east-1.amazonaws.com").rstrip("/")
SITE = os.environ.get("SITE_URL", "https://dashtick.app").rstrip("/")


def main():
    env = dict(os.environ, API_URL=API, SITE_HOST="dashtick.app", PYTHONDONTWRITEBYTECODE="1")
    subprocess.run([sys.executable, str(ROOT / "build.py")], check=True, env=env)

    if WWW.exists():
        shutil.rmtree(WWW)
    WWW.mkdir(parents=True)

    html = (SITE_OUT / "index.html").read_text(encoding="utf-8")
    html = html.replace("__API_URL__", API).replace("__SITE_URL__", SITE)
    inject = (
        '<link rel="stylesheet" href="native.css">'
        '<script src="bridge.js"></script>'
        '<script src="app11.js"></script>'
    )
    if "bridge.js" not in html:
        html = html.replace("</head>", inject + "</head>", 1)
    # Relative asset URLs so the bundled app does not depend on the website.
    html = html.replace('href="/icon', 'href="icon').replace('href="/favicon', 'href="favicon')
    html = html.replace('href="/apple-touch-icon.png"', 'href="apple-touch-icon.png"')
    html = html.replace('href="/manifest.webmanifest"', 'href="manifest.webmanifest"')
    (WWW / "index.html").write_text(html, encoding="utf-8")

    for name in (
        "icon.svg", "icon-192.png", "icon-512.png", "icon-512-maskable.png",
        "favicon.ico", "favicon-48.png", "favicon-96.png", "favicon-192.png",
        "apple-touch-icon.png", "manifest.webmanifest",
    ):
        src = FE / name
        if src.is_file():
            shutil.copy2(src, WWW / name)

    shutil.copy2(FE / "native" / "bridge.js", WWW / "bridge.js")
    shutil.copy2(FE / "native" / "app11.js", WWW / "app11.js")
    shutil.copy2(FE / "native" / "native.css", WWW / "native.css")

    privacy_src = SITE_OUT / "privacy" / "index.html"
    if privacy_src.is_file():
        text = privacy_src.read_text(encoding="utf-8").replace("__SITE_URL__", SITE)
        text = text.replace('href="/"', 'href="index.html"').replace('href="/privacy/"', 'href="privacy.html"')
        (WWW / "privacy.html").write_text(text, encoding="utf-8")

    leftover = [p.name for p in WWW.iterdir() if p.suffix in {".py", ".env"}]
    if leftover:
        raise SystemExit("unexpected files in www: " + ", ".join(leftover))
    if "__API_URL__" in html or "__SITE_URL__" in html:
        raise SystemExit("unreplaced placeholder in mobile index.html")
    print(f"Mobile web bundle written to {WWW} ({API})")


if __name__ == "__main__":
    main()
