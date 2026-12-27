#!/usr/bin/env python3
"""AEGIS-SAR v8 PHASE 2d — multi-epoch evidence renderer.

For every AOI with 6 epochs:
  * AOI-level georeferenced drapes for the map: sar_t{i} (T0-matched stretch),
    opt_t{i} (S2 median composite), xray_t{i>=1} (cumulative robust-z vs T0,
    transparent cyan/amber/crimson) with exact [W,S,E,N] bounds.
  * Per survivor: epochChips — annotated + plain SAR and OPTICAL chips for
    EVERY epoch, plus an opaque dark-backed X-RAY chip per epoch >= 1
    (canvas premultiplication can never darken thumbnails again).
  * PIXEL-TRUTH VOID GATES on every chip: 96x96 downsample, std > 10,
    < 85% pure black — voids excluded with recorded reasons.
  * bbox contour ring (lon/lat) per candidate for the map + lightbox.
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
CROP = 160
VOID_BLACK_PCT = 0.85
VOID_STD = 10.0
MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"


def db(a):
    return 10.0 * np.log10(np.maximum(a, 1e-4))


def font(sz):
    try:
        return ImageFont.truetype(MONO, sz)
    except Exception:
        return ImageFont.load_default()


def audit_png(path):
    im = Image.open(path).convert("L").resize((96, 96))
    g = np.asarray(im, dtype=np.float32)
    if g.size == 0:
        return False, "empty"
    black = float((g <= 8).mean())
    std = float(g.std())
    if black > VOID_BLACK_PCT:
        return False, f"{black*100:.1f}% pure-black"
    if std < VOID_STD:
        return False, f"std={std:.2f} uniform"
    return True, f"ok std={std:.1f} black={black*100:.1f}%"


def save_and_audit(img, path):
    img.save(path)
    return audit_png(path)


def stretch_lo_hi(a, lo_p=2, hi_p=98):
    v = np.nan_to_num(a, nan=np.nanpercentile(a, 5))
    return float(np.nanpercentile(v, lo_p)), float(np.nanpercentile(v, hi_p))


def gray_png(a, lo=None, hi=None):
    v = np.nan_to_num(a, nan=np.nanpercentile(a, 5))
    if lo is None or hi is None:
        lo, hi = stretch_lo_hi(v)
    if hi - lo < 1e-6:
        hi = lo + 1e-6
    g = np.clip((v - lo) / (hi - lo), 0, 1)
    return Image.fromarray((g * 255).astype(np.uint8), mode="L").convert("RGB"), (lo, hi)


def delta_png(z, vmin=0.0, vmax=8.0):
    v = np.nan_to_num(z, nan=0.0)
    t = np.clip((v - vmin) / (vmax - vmin), 0, 1)
    h, w = t.shape
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    c1 = np.array([0, 190, 200], dtype=np.float32)
    c2 = np.array([255, 176, 32], dtype=np.float32)
    c3 = np.array([230, 57, 70], dtype=np.float32)
    below = t <= 0.5
    mid = ~below
    frac1 = np.clip(t[below] / 0.5, 0, 1)[:, None]
    frac2 = np.clip((t[mid] - 0.5) / 0.5, 0, 1)[:, None]
    rgba[below, :3] = (c1[None, :] * (1 - frac1) + c2[None, :] * frac1).astype(np.uint8)
    rgba[mid, :3] = (c2[None, :] * (1 - frac2) + c3[None, :] * frac2).astype(np.uint8)
    rgba[..., 3] = (np.clip(t, 0.04, 1.0) * 235).astype(np.uint8)
    return Image.fromarray(rgba, mode="RGBA")


def opt_png(arr3):
    v = np.nan_to_num(arr3, nan=0.0)
    v = np.clip(v, 0, 255).astype(np.uint8).transpose(1, 2, 0)
    return Image.fromarray(v)


def crop(arr, r, c, half=CROP // 2):
    r0 = max(0, r - half)
    c0 = max(0, c - half)
    r1 = min(arr.shape[-2], r + half)
    c1 = min(arr.shape[-1], c + half)
    return arr[..., r0:r1, c0:c1]


def annotate(img, outline_px=None, date_text="", title="", res_m=PX):
    im = img.convert("RGB").copy()
    d = ImageDraw.Draw(im, "RGBA")
    W, H = im.size
    fh = 22
    d.rectangle([0, 0, W, fh], fill=(2, 6, 23, 235))
    d.text((6, 4), title, fill=(16, 185, 129), font=font(13))
    if date_text:
        tw = d.textlength(date_text, font=font(11))
        d.text((W - tw - 6, 4), date_text, fill=(226, 232, 240), font=font(11))
    if outline_px:
        d.line(outline_px, fill=(255, 200, 20, 255), width=3, joint="curve")
    target_px = 0.28 * W
    meters = max(50, int(round((target_px * res_m) / 50) * 50))
    bar_px = int(round(meters / res_m))
    x0, y0 = 10, H - 14
    d.rectangle([x0, y0 - 5, x0 + bar_px, y0], fill=(255, 255, 255, 235))
    label = f"{meters} m" if meters < 1000 else f"{meters // 1000} km"
    d.text((x0 + bar_px + 6, y0 - 14), label, fill=(255, 255, 255), font=font(12))
    nx, ny = W - 18, H - 30
    d.line([(nx, ny + 12), (nx, ny - 12)], fill=(255, 255, 255), width=2)
    d.polygon([(nx, ny - 17), (nx - 5, ny - 8), (nx + 5, ny - 8)], fill=(255, 255, 255))
    d.text((nx - 4, ny + 2), "N", fill=(255, 255, 255), font=font(12))
    return im


def poly_outline_local(c, half=CROP // 2):
    r, col = c["rowCol"]
    area_px = max(c["areaM2"] / (PX * PX), 4)
    rad = int(round((area_px / np.pi) ** 0.5))
    cx = cy = half
    pts = []
    for k in range(0, 360, 10):
        a = np.deg2rad(k)
        pts.append((cx + rad * np.cos(a), cy + rad * np.sin(a)))
    return pts


def bbox_ring(c, tr, gx, gy, rows, cols):
    r0, r1, c0, c1 = c["bboxRC"]
    pts_px = [(c0, r0), (c1, r0), (c1, r1), (c0, r1), (c0, r0)]
    ring = []
    for (cc, rr) in pts_px:
        cc = int(np.clip(cc, 0, cols - 1))
        rr = int(np.clip(rr, 0, rows - 1))
        lo, la = tr.transform(float(gx[rr, cc]), float(gy[rr, cc]))
        ring.append([round(float(lo), 6), round(float(la), 6)])
    return ring


def main():
    os.makedirs(f"{PUB}/panels", exist_ok=True)
    os.makedirs(f"{PUB}/drapes", exist_ok=True)
    voids = []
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
        tr = Transformer.from_crs(f"EPSG:{epsg}", "EPSG:4326", always_xy=True)
        yy, xx = np.mgrid[0:rows, 0:cols]
        gx = x0 + xx * PX
        gy = y1 - yy * PX

        def ll(xm, ym):
            lo, la = tr.transform(xm, ym)
            return round(float(lo), 6), round(float(la), 6)

        W_, N_ = ll(x0, y1)
        E_, S_ = ll(x0 + cols * PX, y1 - rows * PX)
        corners = [[W_, N_], [E_, N_], [E_, S_], [W_, S_]]
        bounds = [W_, S_, E_, N_]

        drape_dir = f"{PUB}/drapes/{name}"
        os.makedirs(drape_dir, exist_ok=True)
        epoch_dates = {e["tag"]: e["utc"][:10] for e in res["epochs"]}

        # ---- AOI drapes: SAR (T0-matched), OPT, XRAY (vs T0) per epoch ----
        t0_img, (lo, hi) = gray_png(vv["T0"])
        sar, opt, xray = [], [], []
        for t in tags:
            si, _ = gray_png(vv[t], lo, hi)
            ok, rr_ = save_and_audit(si, f"{drape_dir}/sar_{t.lower()}.png")
            sar.append(f"data/drapes/{name}/sar_{t.lower()}.png" if ok else "")
            if not ok:
                voids.append(f"{name}/sar_{t.lower()}.png: {rr_}")
            op = f"{OPT}/{name}_{t.lower()}_opt.npz"
            if os.path.exists(op):
                oi = opt_png(np.load(op)["visual"])
                ok, rr_ = save_and_audit(oi, f"{drape_dir}/opt_{t.lower()}.png")
                opt.append(f"data/drapes/{name}/opt_{t.lower()}.png" if ok else "")
                if not ok:
                    voids.append(f"{name}/opt_{t.lower()}.png: {rr_}")
            else:
                opt.append("")
            if t == "T0":
                xray.append(None)
                continue
            dV = vv[t] - vv["T0"]
            dH = vh[t] - vh["T0"]
            s = dV + dH
            m = np.nanmedian(s)
            mad = np.nanmedian(np.abs(s - m))
            sd = 1.4826 * mad if mad > 1e-9 else (np.nanstd(s) or 1.0)
            z = (s - m) / sd
            xi = delta_png(z)
            bg = Image.new("RGBA", xi.size, (4, 8, 14, 255))
            ok, rr_ = save_and_audit(Image.alpha_composite(bg, xi).convert("RGB"),
                                     f"{drape_dir}/xray_{t.lower()}.png")
            xray.append(f"data/drapes/{name}/xray_{t.lower()}.png" if ok else None)
            if not ok:
                voids.append(f"{name}/xray_{t.lower()}.png: {rr_}")

        meta_out = {"corners": corners, "bounds": bounds,
                    "sar": sar, "opt": opt, "xray": xray,
                    "tags": tags}
        json.dump(meta_out, open(f"{STG}/{name}_drapes.json", "w"), indent=1)

        # ---- per-survivor epochChips ----
        for c in res.get("candidates", []):
            if c.get("rejected"):
                continue
            cid = f"{name}_f{c['id']:04d}"
            pdir = f"{PUB}/panels/{cid}"
            os.makedirs(pdir, exist_ok=True)
            r, col = c["rowCol"]
            outline = poly_outline_local(c)
            clo, chi = stretch_lo_hi(crop(vv["T0"], r, col))
            chips = []
            for i, t in enumerate(tags):
                chip = {"tag": t}
                date_t = epoch_dates.get(t, "")
                si, _ = gray_png(crop(vv[t], r, col), clo, chi)
                a = annotate(si, outline, date_t, f"{t} · SAR 10 m · {name}")
                okA, rA = save_and_audit(a, f"{pdir}/sar_{t.lower()}_a.png")
                if okA:
                    chip["sar"] = f"data/panels/{cid}/sar_{t.lower()}_a.png"
                else:
                    voids.append(f"{cid}/sar_{t.lower()}_a: {rA}")
                p = annotate(gray_png(crop(vv[t], r, col))[0], None, "", f"{t} SAR PLAIN")
                okP, _ = save_and_audit(p, f"{pdir}/sar_{t.lower()}_p.png")
                if okP and okA:
                    chip["sarPlain"] = f"data/panels/{cid}/sar_{t.lower()}_p.png"
                op = f"{OPT}/{name}_{t.lower()}_opt.npz"
                if os.path.exists(op):
                    oim = opt_png(np.load(op)["visual"])
                    half = CROP // 2
                    box = (max(0, col - half), max(0, r - half),
                           min(oim.width, col + half), min(oim.height, r + half))
                    oa = annotate(oim.crop(box), outline, date_t, f"{t} · S2 OPTICAL · {name}")
                    okO, rO = save_and_audit(oa, f"{pdir}/opt_{t.lower()}_a.png")
                    if okO:
                        chip["opt"] = f"data/panels/{cid}/opt_{t.lower()}_a.png"
                    else:
                        voids.append(f"{cid}/opt_{t.lower()}_a: {rO}")
                    opn = oim.crop(box)
                    okQ, _ = save_and_audit(opn, f"{pdir}/opt_{t.lower()}_p.png")
                    if okQ and okO:
                        chip["optPlain"] = f"data/panels/{cid}/opt_{t.lower()}_p.png"
                if t != "T0":
                    dV = vv[t] - vv["T0"]
                    dH = vh[t] - vh["T0"]
                    s = dV + dH
                    m = np.nanmedian(s)
                    mad = np.nanmedian(np.abs(s - m))
                    sd = 1.4826 * mad if mad > 1e-9 else (np.nanstd(s) or 1.0)
                    z = (s - m) / sd
                    xi = delta_png(crop(z, r, col))
                    bg = Image.new("RGBA", xi.size, (4, 8, 14, 255))
                    okX, rX = save_and_audit(Image.alpha_composite(bg, xi).convert("RGB"),
                                             f"{pdir}/xray_{t.lower()}_a.png")
                    if okX:
                        chip["xray"] = f"data/panels/{cid}/xray_{t.lower()}_a.png"
                    else:
                        voids.append(f"{cid}/xray_{t.lower()}_a: {rX}")
                if any(k in chip for k in ("sar", "opt", "xray")):
                    chips.append(chip)
            c["epochChips"] = chips
            c["contour"] = bbox_ring(c, tr, gx, gy, rows, cols)
            # legacy panels list for backward compat: [sar T0, sar last, xray last, opt last, opt T0]
            by_tag = {ch["tag"]: ch for ch in chips}
            legacy = [by_tag.get("T0", {}).get("sar", ""),
                      by_tag.get(tags[-1], {}).get("sar", ""),
                      by_tag.get(tags[-1], {}).get("xray", ""),
                      by_tag.get(tags[-1], {}).get("opt", ""),
                      by_tag.get("T0", {}).get("opt", "")]
            c["panels"] = [p for p in legacy if p]
            c["cropsCenterRC"] = [r, col]

        json.dump(res, open(path, "w"), indent=1)
        n_surv = sum(1 for c in res["candidates"] if not c.get("rejected"))
        print(f"{name}: drapes sar={sum(1 for x in sar if x)}/6 opt={sum(1 for x in opt if x)}/6 "
              f"xray={sum(1 for x in xray if x)}/5 survivors={n_surv}", flush=True)
    print(f"\nVOID-GATE REJECTIONS: {len(voids)}")
    for v in voids[:16]:
        print("  VOID:", v)
    json.dump({"voids": voids}, open(f"{STG}/void_audit_v8.json", "w"), indent=1)


if __name__ == "__main__":
    main()
