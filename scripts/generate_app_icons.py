#!/usr/bin/env python3
"""Build Capacitor icon/splash sources from the existing DashTick mark."""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "frontend" / "icon-512.png"
OUT = ROOT / "mobile" / "resources"
CREAM = (246, 243, 238, 255)
DARK = (19, 17, 16, 255)
ORANGE = (228, 87, 46, 255)


def fit_icon(size, pad_ratio=0.0, bg=None):
    mark = Image.open(SRC).convert("RGBA")
    canvas = Image.new("RGBA", (size, size), bg if bg else (0, 0, 0, 0))
    inner = int(size * (1 - 2 * pad_ratio))
    mark = mark.resize((inner, inner), Image.Resampling.LANCZOS)
    off = (size - inner) // 2
    canvas.paste(mark, (off, off), mark)
    return canvas


def splash(size, bg):
    canvas = Image.new("RGBA", (size, size), bg)
    icon = fit_icon(int(size * 0.28), 0.0, None)
    off = (size - icon.size[0]) // 2
    canvas.paste(icon, (off, off), icon)
    return canvas.convert("RGB")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    fit_icon(1024, 0.0, CREAM).convert("RGB").save(OUT / "icon.png", "PNG")
    # Adaptive foreground: keep the mark inside the 66% safe zone.
    fit_icon(1024, 0.18, None).save(OUT / "icon-foreground.png", "PNG")
    Image.new("RGB", (1024, 1024), ORANGE[:3]).save(OUT / "icon-background.png", "PNG")
    splash(2732, CREAM).save(OUT / "splash.png", "PNG")
    splash(2732, DARK).save(OUT / "splash-dark.png", "PNG")
    print("wrote", OUT)


if __name__ == "__main__":
    main()
