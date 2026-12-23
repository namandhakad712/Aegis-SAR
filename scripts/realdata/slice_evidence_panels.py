#!/usr/bin/env python3
"""Slice the real evidence triptych into before / after / delta panels.

The seg-009 evidence map is a 3-panel render (T0 | T1 | delta-Z) of REAL
NISAR pixels. This slices it into three standalone panel images so the
gallery dossier can show before/after/difference views explicitly.
Pure pixel surgery — no resampling, no re-rendering, no synthetic pixels.
"""
from __future__ import annotations

from PIL import Image

SRC = "/home/z/my-project/gallery/assets/cases/seg009_033035_maps.png"
PREFIX = "/home/z/my-project/gallery/assets/cases/seg009_033035"

im = Image.open(SRC)
w, h = im.size
print(f"source: {w}x{h}")

# 3 equal panels (matplotlib subplots -> equal thirds)
third = w // 3
panels = {
    "before": im.crop((0, 0, third, h)),          # T0 acquisition
    "after": im.crop((third, 0, 2 * third, h)),   # T1 acquisition
    "delta": im.crop((2 * third, 0, w, h)),       # delta-Z structural map
}
for name, img in panels.items():
    out = f"{PREFIX}_{name}.png"
    img.save(out, optimize=True)
    print(f"{name}: {img.size} -> {out}")

# sanity: non-blank check on each panel
for name in panels:
    g = panels[name].convert("L")
    hist = g.histogram()
    nonwhite = 1 - hist[255] / sum(hist)
    assert nonwhite > 0.02, f"panel {name} looks blank!"
    print(f"  {name} non-white ratio: {nonwhite:.3f}")
print("OK")
