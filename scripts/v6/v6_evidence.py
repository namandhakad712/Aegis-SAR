#!/usr/bin/env python3
"""AEGIS-SAR v6 PHASE 2d — evidence renders + georeferenced terrain drapes.

For every physics survivor (data/real/v6/candidates/{aoi}.json):
  * per-candidate 6-chip panel set: SAR T0, SAR T1, optical T1, Δ double-bounce
    heatmap, optical T0, and a labeled 2x2 museum-grade composite sheet;
  * AOI-level georeferenced drape PNGs for the 3D globe: T1 radar dB,
    Δ double-bounce heatmap, optical true color (image-source corner coords
    emitted for the console).
Everything derives from the staged 10 m arrays; nothing is invented. Missing
optical coverage renders as an absent panel (honest gap), never a fake.
"""
from __future__ import annotations

import glob
import json
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from pyproj import Transformer

STG = "/home/z/my-project/v6cache/staged"
OPT = "/home/z/my-project/v6cache/opt"
CAND = "/home/z/my-project/aegis-push/data/real/v6/candidates"
PUB = "/home/z/my-project/aegis-v5/web/public/data"

PX = 10.0
CROP = 160  # 1.6 km crop side at 10 m — keeps flagged targets legible


def db(a):
    return 10.0 * np.log10(np.maximum(a, 1e-4))


def gray_png(a, lo_p=2, hi_p=98):
    v = np.nan_to_num(a, nan=np.nanpercentile(a, 5))
    lo, hi = np.nanpercentile(v, lo_p), np.nanpercentile(v, hi_p)
    if hi - lo < 1e-6:
        hi = lo + 1e-6
    g = np.clip((v - lo) / (hi - lo), 0, 1)
    return Image.fromarray((g * 255).astype(np.uint8), mode="L").convert("RGB")


def heat_png(z, vmin=0, vmax=8):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.cm as cm
    v = np.nan_to_num(z, nan=vmin)
    norm = np.clip((v - vmin) / (vmax - vmin), 0, 1)
    cmap = matplotlib.colormaps["inferno"]
    rgba = cmap(norm)
    alpha = np.where(np.isfinite(z), 255, 0).astype(np.uint8)
    img = (rgba[:, :, :3] * 255).astype(np.uint8)
    out = np.dstack([img, alpha])
    return Image.fromarray(out, mode="RGBA")


def opt_png(arr3):
    v = np.nan_to_num(arr3, nan=0.0)
    v = np.clip(v, 0, 255).astype(np.uint8).transpose(1, 2, 0)
    return Image.fromarray(v)


def label_img(img, text):
    img = img.copy().convert("RGB")
    d = ImageDraw.Draw(img)
    try:
        f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 15)
    except Exception:
        f = ImageFont.load_default()
    d.rectangle([0, 0, img.width, 26], fill=(2, 6, 23))
    d.text((8, 6), text, fill=(16, 185, 129), font=f)
    return img


def composite_sheet(p_t0, p_t1, p_dz, p_opt, out_path):
    W = 560
    cell = W // 2
    for im in (p_t0, p_t1, p_dz, p_opt):
        im.thumbnail((cell, cell))
    sheet = Image.new("RGB", (W, W), (2, 6, 23))
    sheet.paste(p_t0, (0, 0))
    sheet.paste(p_t1, (cell, 0))
    sheet.paste(p_dz, (0, cell))
    sheet.paste(p_opt, (cell, cell))
    d = ImageDraw.Draw(sheet)
    try:
        f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 12)
    except Exception:
        f = ImageFont.load_default()
    d.rectangle([0, 0, W, 20], fill=(2, 6, 23))
    d.text((6, 4), "T0 SAR dB (10 m)", fill=(226, 232, 240), font=f)
    d.text((cell + 6, 4), "T1 SAR dB (10 m)", fill=(226, 232, 240), font=f)
    d.text((6, cell + 4), "DELTA Z (double-bounce)", fill=(226, 232, 240), font=f)
    d.text((cell + 6, cell + 4), "SENTINEL-2 OPTICAL", fill=(226, 232, 240), font=f)
    sheet.save(out_path)


def crop(arr, r, c, half=CROP // 2):
    r0 = max(0, r - half)
    c0 = max(0, c - half)
    r1 = min(arr.shape[-2], r + half)
    c1 = min(arr.shape[-1], c + half)
    return arr[..., r0:r1, c0:c1]


def main():
    os.makedirs(f"{PUB}/panels", exist_ok=True)
    os.makedirs(f"{PUB}/drapes", exist_ok=True)
    summary = {}
    for path in sorted(glob.glob(f"{CAND}/*.json")):
        name = os.path.basename(path)[:-5]
        res = json.load(open(path))
        meta = json.load(open(f"{STG}/{name}_meta.json"))
        d = np.load(f"{STG}/{name}_s1.npz")
        tags = [str(t) for t in d["tags"]]
        vv = {t: db(d["vv"][i]) for i, t in enumerate(tags)}
        vh = {t: db(d["vh"][i]) for i, t in enumerate(tags)}
        epsg = res["grid"]["epsg"]
        x0, y1 = res["grid"]["x0"], res["grid"]["y1"]
        rows, cols = res["grid"]["rows"], res["grid"]["cols"]

        # drapes on the AOI grid
        tr = Transformer.from_crs(f"EPSG:{epsg}", "EPSG:4326", always_xy=True)
        def corner(xm, ym):
            lo, la = tr.transform(xm, ym)
            return [round(lo, 6), round(la, 6)]
        corners = [
            corner(x0, y1),
            corner(x0 + cols * PX, y1),
            corner(x0 + cols * PX, y1 - rows * PX),
            corner(x0, y1 - rows * PX),
        ]
        drape_dir = f"{PUB}/drapes/{name}"
        os.makedirs(drape_dir, exist_ok=True)
        cogs = {}
        if all(t in tags for t in ("T0", "T1")):
            # T1 radar dB drape
            t1 = vv["T1"]
            # t1 grid may be (rows, cols) 2-D
            gray_png(t1).save(f"{drape_dir}/t1_hh.png")
            cogs["t1_hh"] = f"data/drapes/{name}/t1_hh.png"
            gray_png(vv["T0"]).save(f"{drape_dir}/t0_hh.png")
            cogs["t0_hh"] = f"data/drapes/{name}/t0_hh.png"
            # delta double-bounce heatmap: robust Z of (dVV + dVH)
            dVV = vv["T1"] - vv["T0"]
            dVH = vh["T1"] - vh["T0"]
            s = dVV + dVH
            m = np.nanmedian(s)
            mad = np.nanmedian(np.abs(s - m))
            sd = 1.4826 * mad if mad > 1e-9 else (np.nanstd(s) or 1.0)
            z = (s - m) / sd
            heat_png(z).save(f"{drape_dir}/delta_z.png")
            cogs["delta_z"] = f"data/drapes/{name}/delta_z.png"
        opt = {}
        for tag in ("t0", "t1"):
            p = f"{OPT}/{name}_{tag}_opt.npz"
            if os.path.exists(p):
                o = np.load(p)
                opt_png(o["visual"]).save(f"{drape_dir}/pol_rgb_{tag}.png")
                opt[tag] = f"data/drapes/{name}/pol_rgb_{tag}.png"
        if "t1" in opt:
            cogs["pol_rgb"] = opt["t1"]

        # panels per survivor
        panels_made = 0
        for c in res.get("candidates", []):
            if c.get("rejected"):
                continue
            cid = f"{name}_f{c['id']:04d}"
            pdir = f"{PUB}/panels/{cid}"
            os.makedirs(pdir, exist_ok=True)
            r, col = c["rowCol"]
            panels = []
            if all(t in tags for t in ("T0", "T1")):
                p0 = label_img(gray_png(crop(vv["T0"], r, col)), f"T0 SAR dB · {c['id']} · {name}")
                p1 = label_img(gray_png(crop(vv["T1"], r, col)), f"T1 SAR dB · {c['id']} · {name}")
                p0.save(f"{pdir}/sar_t0.png")
                p1.save(f"{pdir}/sar_t1.png")
                dz = heat_png(crop(z, r, col))
                dz = dz.convert("RGB")
                label_img(dz, f"DELTA Z · z={c['zAll']} · {name}").save(f"{pdir}/dz_heat.png")
                panels += [f"data/panels/{cid}/sar_t0.png", f"data/panels/{cid}/sar_t1.png"]
            ot1 = f"{OPT}/{name}_t1_visual.png"
            ot0 = f"{OPT}/{name}_t0_visual.png"
            if os.path.exists(ot1):
                oim = Image.open(ot1)
                orr, occ = c["rowCol"]
                half = CROP // 2
                box = (max(0, occ - half), max(0, orr - half),
                       min(oim.width, occ + half), min(oim.height, orr + half))
                label_img(oim.crop(box), f"SENTINEL-2 T1 10 m · {name}").save(f"{pdir}/opt_t1.png")
                panels.append(f"data/panels/{cid}/opt_t1.png")
                if os.path.exists(ot0):
                    label_img(Image.open(ot0).crop(box), f"SENTINEL-2 T0 10 m · {name}").save(f"{pdir}/opt_t0.png")
                    panels.append(f"data/panels/{cid}/opt_t0.png")
            if len(panels) >= 4 and os.path.exists(f"{pdir}/sar_t0.png"):
                composite_sheet(
                    Image.open(f"{pdir}/sar_t0.png"), Image.open(f"{pdir}/sar_t1.png"),
                    Image.open(f"{pdir}/dz_heat.png"),
                    Image.open(f"{pdir}/opt_t1.png") if os.path.exists(f"{pdir}/opt_t1.png")
                    else Image.new("RGB", (280, 280), (2, 6, 23)),
                    f"{pdir}/composite.png")
                panels.append(f"data/panels/{cid}/composite.png")
            c["panels"] = panels
            c["cropsCenterRC"] = [r, col]
            panels_made += 1
        # stash drapes meta for the feed builder
        meta_out = {"corners": corners, "cogs": cogs, "optical": opt}
        json.dump(meta_out, open(f"{STG}/{name}_drapes.json", "w"), indent=1)
        # persist panel paths back into the candidates artifact — the feed
        # builder reads audit.panels from these files (lost otherwise)
        json.dump(res, open(path, "w"), indent=1)
        summary[name] = {"survivors": sum(1 for c in res["candidates"] if not c.get("rejected")),
                         "panels": panels_made, "cogs": list(cogs.keys())}
        print(f"{name}: drapes={list(cogs.keys())} survivor-panels={panels_made}", flush=True)
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main()
