#!/usr/bin/env python3
"""Download REAL NISAR browse strip PNGs (public, no auth) for the picked
flagship epochs, archive them with sha256 provenance, and write downscaled
site copies for the workstation BROWSE tab. Browses are ASF-generated real
strip quicklooks of each granule — displayed AS browse imagery, clearly
labeled, never presented as AEGIS detections."""
from __future__ import annotations

import hashlib
import json
import subprocess
from pathlib import Path

from PIL import Image

REPO = Path("/home/z/my-project/aegis-push")
PICK = REPO / "data/real/pick"
ARCH = REPO / "data/real/pick/browse"
SITE = REPO / "public/real/browse"

ZONES = ["ladakh_leh", "thar_jaisalmer", "rann_kutch"]


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    ARCH.mkdir(parents=True, exist_ok=True)
    SITE.mkdir(parents=True, exist_ok=True)
    prov = {}
    for zone in ZONES:
        plan = json.load(open(PICK / f"{zone}_plan.json"))
        prov[zone] = []
        for e in plan["epochs"]:
            name = f"{zone}_c{e['cycle']}.png"
            out = ARCH / name
            if not out.exists() or out.stat().st_size < 100_000:
                subprocess.run(["curl", "-sSL", "--retry", "3", "--retry-delay", "3",
                                "--retry-all-errors", "--max-time", "240",
                                "-o", str(out), e["browse_url"]], check=True)
            sz = out.stat().st_size
            with open(out, "rb") as fh:
                if fh.read(8) != b"\x89PNG\r\n\x1a\n":
                    raise SystemExit(f"not a PNG — refusing provenance: {out}")
            with Image.open(out) as im:
                w, h = im.size
                # site copy: cap width 1600, JPEG q88
                scale = min(1.0, 1600 / w)
                im2 = im.convert("RGB").resize((max(1, round(w * scale)),
                                                max(1, round(h * scale))), Image.LANCZOS)
                site_out = SITE / f"{zone}_c{e['cycle']}.jpg"
                im2.save(site_out, "JPEG", quality=88)
                site_kb = site_out.stat().st_size // 1024
            print(f"{name}: {sz:,}B {w}x{h} -> site {site_kb}KB")
            prov[zone].append({
                "cycle": e["cycle"], "date": e["date"], "granuleId": e["granuleId"],
                "browse_url": e["browse_url"], "file": name,
                "bytes": sz, "width": w, "height": h, "sha256": sha256(out),
                "site_copy": f"public/real/browse/{zone}_c{e['cycle']}.jpg",
            })
    out = PICK / "browse_provenance.json"
    json.dump({"source": "ASF BROWSE (public) — real NISAR strip quicklooks",
               "downloaded_utc": __import__("datetime").datetime.utcnow().isoformat() + "Z",
               "zones": prov}, open(out, "w"), indent=1)
    print("provenance:", out)


if __name__ == "__main__":
    main()
