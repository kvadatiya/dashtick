#!/usr/bin/env python3
"""Offline checks for list-link parsing and the mobile web bundle."""
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ID_RE = re.compile(r"^[A-Za-z0-9]{12}$")


def list_id_from_url(url):
    from urllib.parse import urlparse, parse_qs
    u = urlparse(url)
    q = parse_qs(u.query).get("l", [""])[0]
    if ID_RE.match(q):
        return q
    m = re.search(r"/([A-Za-z0-9]{12})/?$", u.path or "")
    if m:
        return m.group(1)
    if u.scheme == "dashtick":
        bits = [b for b in ((u.netloc or "") + "/" + (u.path or "")).split("/") if b]
        for b in bits:
            if ID_RE.match(b):
                return b
    return ""


def main():
    cases = {
        "https://dashtick.app/?l=AbCdEfGhIjKl": "AbCdEfGhIjKl",
        "https://dashtick.app/?l=AbCdEfGhIjKl&lang=de": "AbCdEfGhIjKl",
        "https://dashtick.app/AbCdEfGhIjKl": "AbCdEfGhIjKl",
        "https://dashtick.app/AbCdEfGhIjKl/": "AbCdEfGhIjKl",
        "dashtick://list/AbCdEfGhIjKl": "AbCdEfGhIjKl",
        "https://dashtick.app/": "",
        "https://dashtick.app/privacy/": "",
    }
    for url, want in cases.items():
        got = list_id_from_url(url)
        if got != want:
            raise SystemExit(f"parse {url!r}: got {got!r} want {want!r}")

    subprocess.run([sys.executable, str(ROOT / "scripts" / "build_mobile.py")], check=True)
    www = ROOT / "mobile" / "www"
    html = (www / "index.html").read_text(encoding="utf-8")
    assert "bridge.js" in html and "native.css" in html and "app11.js" in html
    assert (www / "app11.js").is_file()
    assert "https://puuasdnoe7.execute-api.us-east-1.amazonaws.com" in html
    assert "__API_URL__" not in html
    assert (www / "bridge.js").is_file()
    assert (www / "privacy.html").is_file()
    bridge = (www / "bridge.js").read_text(encoding="utf-8")
    assert "dt_offline_ops_v1" in bridge
    assetlinks = json.loads((ROOT / "frontend" / ".well-known" / "assetlinks.json").read_text())
    assert assetlinks[0]["target"]["package_name"] == "app.dashtick"
    plist = (ROOT / "mobile" / "ios" / "App" / "App" / "Info.plist").read_text(encoding="utf-8")
    for key in ("NSMicrophoneUsageDescription", "NSSpeechRecognitionUsageDescription", "NSCameraUsageDescription"):
        assert key in plist, key
    entitlements = (ROOT / "mobile" / "ios" / "App" / "App" / "App.entitlements").read_text(encoding="utf-8")
    assert "applinks:dashtick.app" in entitlements
    print("mobile_unit: ok")


if __name__ == "__main__":
    main()
