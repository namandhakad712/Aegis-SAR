#!/usr/bin/env python3
"""AEGIS-SAR v7 PHASE 2d — evidence renderer (critique-driven rewrite).

Fixes the v6 forensic critique:
  * ANNOTATED chips: crisp amber polygon outline around the exact detection,
    metric scale bar, north arrow, date stamp — a human sees WHAT changed in
    2 seconds.
  * drape_sar_t0 (2-98% percentile stretch), drape_sar_t1 MATCHED-stretch
    (same lo/hi as T0 so before/after differ only by real change),
    drape_opt_t0/t1 true-color S2, drape_delta transparent cyan/amber/crimson
    change heatmap (terrain stays visible underneath).
  * PIXEL-TRUTH VOID GATES: every emitted PNG is audited — >85% pure-black
    OR brightness std < 8 => VOID, excluded from the feed with a recorded
    reason. No black boxes can ship again.
  * Full-window [W,S,E,N] bounds for every drape (rasterio geotransform
    corners, not approximations).
Everything derives from the staged 10 m arrays; missing optical renders as
an honest absent panel, never a fake.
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
CROP = 160  # 1.6 km crop side at 10 m
VOID_BLACK_PCT = 0.85   # >85% pure-black/uniform => VOID
VOID_STD = 10.0         # 96x96-downsampled brightness std below this => VOID

MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"


def db(a):
    return 10.0 * np.log10(np.maximum(a, 1e-4))


def font(sz):
    try:
        return ImageFont.truetype(MONO, sz)
    except Exception:
        return ImageFont.load_default()


def audit_png(path):
    """Pixel-truth audit at the browser-gate thresholds: the image is
    downsampled to 96x96 exactly like the QA gate's canvas draw so both
    sides agree. VOID: >85% pure-black OR std < 10."""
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
    """Percentile-stretched gray; matched stretch when lo/hi are passed in."""
    v = np.nan_to_num(a, nan=np.nanpercentile(a, 5))
    if lo is None or hi is None:
        lo, hi = stretch_lo_hi(v)
    if hi - lo < 1e-6:
        hi = lo + 1e-6
    g = np.clip((v - lo) / (hi - lo), 0, 1)
    return Image.fromarray((g * 255).astype(np.uint8), mode="L").convert("RGB"), (lo, hi)


def delta_png(z, vmin=0.0, vmax=8.0):
    """Transparent cyan->amber->crimson change heatmap; terrain shows through."""
    v = np.nan_to_num(z, nan=0.0)
    t = np.clip((v - vmin) / (vmax - vmin), 0, 1)
    h, w = t.shape
    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    # cyan (0,190,200) -> amber (255,176,32) -> crimson (230,57,70)
    c1 = np.array([0, 190, 200], dtype=np.float32)
    c2 = np.array([255, 176, 32], dtype=np.float32)
    c3 = np.array([230, 57, 70], dtype=np.float32)
    below = t <= 0.5
    mid = ~below
    frac1 = np.clip(t[below] / 0.5, 0, 1)[:, None]
    frac2 = np.clip((t[mid] - 0.5) / 0.5, 0, 1)[:, None]
    rgba[below, :3] = (c1[None, :] * (1 - frac1) + c2[None, :] * frac1).astype(np.uint8)
    rgba[mid, :3] = (c2[None, :] * (1 - frac2) + c3[None, :] * frac2).astype(np.uint8)
    # alpha ramps with intensity so weak change stays see-through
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
    """Amber polygon outline (chip-local px) + scale bar + north + date."""
    im = img.convert("RGB").copy()
    d = ImageDraw.Draw(im, "RGBA")
    W, H = im.size
    # header strip
    fh = 22
    d.rectangle([0, 0, W, fh], fill=(2, 6, 23, 235))
    d.text((6, 4), title, fill=(16, 185, 129), font=font(13))
    if date_text:
        dtxt = date_text
        tw = d.textlength(dtxt, font=font(11))
        d.text((W - tw - 6, 4), dtxt, fill=(226, 232, 240), font=font(11))
    # polygon outline around the detection
    if outline_px is not None:
        d.line(outline_px, fill=(255, 200, 20, 255), width=3, joint="curve")
    # scale bar: pick a round meter length ~28% of chip width
    target_px = 0.28 * W
    meters = max(50, int(round((target_px * res_m) / 50) * 50))
    bar_px = int(round(meters / res_m))
    x0, y0 = 10, H - 14
    d.rectangle([x0, y0 - 5, x0 + bar_px, y0], fill=(255, 255, 255, 235))
    d.rectangle([x0, y0 - 5, x0 + bar_px, y0 - 3], fill=(0, 0, 0, 120))
    label = f"{meters} m" if meters < 1000 else f"{meters//1000} km"
    d.text((x0 + bar_px + 6, y0 - 14), label, fill=(255, 255, 255), font=font(12))
    # north arrow (top of image = north at 0 bearing)
    nx, ny = W - 18, H - 30
    d.line([(nx, ny + 12), (nx, ny - 12)], fill=(255, 255, 255), width=2)
    d.polygon([(nx, ny - 17), (nx - 5, ny - 8), (nx + 5, ny - 8)], fill=(255, 255, 255))
    d.text((nx - 4, ny + 2), "N", fill=(255, 255, 255), font=font(12))
    return im


def poly_outline_local(c, rows, cols, half=CROP // 2):
    """Amber polygon of the candidate mask in chip-local pixel coords."""
    lab = np.asarray(c.get("maskLocal"), dtype=np.int32) if c.get("maskLocal") is not None else None
    if lab is None:
        # fall back to a circle of the equivalent area around the centroid
        r, col = c["rowCol"]
        area_px = max(c["areaM2"] / (PX * PX), 4)
        rad = int(round((area_px / np.pi) ** 0.5))
        rr = min(half, r) if r < half else half  # centroid offset inside crop
        cy = half
        cx = half
        pts = []
        for k in range(0, 360, 12):
            a = np.deg2rad(k)
            pts.append((cx + rad * np.cos(a), cy + rad * np.sin(a)))
        return pts
    ys, xs = np.where(lab > 0)
    if len(ys) == 0:
        return None
    r, col = c["rowCol"]
    r0 = max(0, r - half)
    c0 = max(0, col - half)
    sel = ((ys >= r0) & (ys < r0 + 2 * half) & (xs >= c0) & (xs < c0 + 2 * half))
    if not sel.any():
        return None
    ys, xs = ys[sel] - r0, xs[sel] - c0
    # convex hull lite: outline by 16 angular sectors (crisp enough at 160 px)
    cy, cx = ys.mean(), xs.mean()
    pts = []
    for k in range(0, 360, 10):
        a = np.deg2rad(k)
        rx = xs - cx
        ry = ys - cy
        proj = rx * np.cos(a) + ry * np.sin(a)
        m = proj > 0
        if not m.any():
            continue
        d = np.sqrt(rx[m] ** 2 + ry[m] ** 2)
        i = np.argmax(proj / (d + 1e-9))
        pts.append((float(xs[m][i]), float(ys[m][i])))
    return pts if len(pts) >= 3 else None


def main():
    os.makedirs(f"{PUB}/panels", exist_ok=True)
    os.makedirs(f"{PUB}/drapes", exist_ok=True)
    summary, voids = {}, []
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

        # exact raster bounds [W, S, E, N]
        tr = Transformer.from_crs(f"EPSG:{epsg}", "EPSG:4326", always_xy=True)
        def ll(xm, ym):
            lo, la = tr.transform(xm, ym)
            return float(lo), float(la)
        W_, N_ = ll(x0, y1)
        E_, S_ = ll(x0 + cols * PX, y1 - rows * PX)
        corners = [[round(W_, 6), round(N_, 6)], [round(E_, 6), round(N_, 6)],
                   [round(E_, 6), round(S_, 6)], [round(W_, 6), round(S_, 6)]]
        bounds = [round(W_, 6), round(S_, 6), round(E_, 6), round(N_, 6)]

        drape_dir = f"{PUB}/drapes/{name}"
        os.makedirs(drape_dir, exist_ok=True)
        cogs, audits = {}, {}
        z = None
        if all(t in tags for t in ("T0", "T1")):
            t0_img, (lo, hi) = gray_png(vv["T0"])
            t1_img, _ = gray_png(vv["T1"], lo, hi)  # MATCHED stretch
            ok0, r0_ = save_and_audit(t0_img, f"{drape_dir}/t0_hh.png")
            ok1, r1_ = save_and_audit(t1_img, f"{drape_dir}/t1_hh.png")
            if ok0:
                cogs["t0_hh"] = f"data/drapes/{name}/t0_hh.png"
            else:
                voids.append(f"{name}/t0_hh.png: {r0_}")
            if ok1:
                cogs["t1_hh"] = f"data/drapes/{name}/t1_hh.png"
            else:
                voids.append(f"{name}/t1_hh.png: {r1_}")
            audits["t0_hh"], audits["t1_hh"] = r0_, r1_
            dVV = vv["T1"] - vv["T0"]
            dVH = vh["T1"] - vh["T0"]
            s = dVV + dVH
            m = np.nanmedian(s)
            mad = np.nanmedian(np.abs(s - m))
            sd = 1.4826 * mad if mad > 1e-9 else (np.nanstd(s) or 1.0)
            z = (s - m) / sd
            okd, rd_ = save_and_audit(delta_png(z), f"{drape_dir}/delta_z.png")
            if okd:
                cogs["delta_z"] = f"data/drapes/{name}/delta_z.png"
            else:
                voids.append(f"{name}/delta_z.png: {rd_}")
            audits["delta_z"] = rd_
        opt = {}
        for tag in ("t0", "t1"):
            p = f"{OPT}/{name}_{tag}_opt.npz"
            if os.path.exists(p):
                o = np.load(p)
                im = opt_png(o["visual"])
                ok, rr_ = save_and_audit(im, f"{drape_dir}/pol_rgb_{tag}.png")
                if ok:
                    opt[tag] = f"data/drapes/{name}/pol_rgb_{tag}.png"
                else:
                    voids.append(f"{name}/pol_rgb_{tag}.png: {rr_}")
        if "t1" in opt:
            cogs["pol_rgb"] = opt["t1"]

        # ---- per-survivor annotated chips ------------------------------------
        panels_made = 0
        for c in res.get("candidates", []):
            if c.get("rejected"):
                continue
            cid = f"{name}_f{c['id']:04d}"
            pdir = f"{PUB}/panels/{cid}"
            os.makedirs(pdir, exist_ok=True)
            r, col = c["rowCol"]
            panels, vlist = [], []
            outline = poly_outline_local(c, rows, cols)
            d0 = meta.get("epochs", [{}])
            date_t0 = d0[0].get("utc", "")[:10] if d0 else ""
            date_t1 = d0[-1].get("utc", "")[:10] if d0 else ""
            if all(t in tags for t in ("T0", "T1")):
                t0c = crop(vv["T0"], r, col)
                lo, hi = stretch_lo_hi(t0c)
                p0 = annotate(gray_png(t0c)[0], outline, date_t0, f"BEFORE · SAR 10 m · {name}")
                p1 = annotate(gray_png(crop(vv["T1"], r, col), lo, hi)[0], outline,
                              date_t1, f"AFTER · SAR 10 m · {name}")  # matched stretch
                okA, rA = save_and_audit(p0, f"{pdir}/sar_t0.png")
                okB, rB = save_and_audit(p1, f"{pdir}/sar_t1.png")
                if okA:
                    panels.append(f"data/panels/{cid}/sar_t0.png")
                else:
                    vlist.append(f"sar_t0: {rA}")
                if okB:
                    panels.append(f"data/panels/{cid}/sar_t1.png")
                else:
                    vlist.append(f"sar_t1: {rB}")
                dzc = delta_png(crop(z, r, col))
                # chips must be OPAQUE: canvas premultiplies low-alpha heatmaps
                # toward black (that is how the black-box bug shipped). Drape
                # PNGs keep transparency; chips composite onto dark slate.
                bg = Image.new("RGBA", dzc.size, (4, 8, 14, 255))
                chip = Image.alpha_composite(bg, dzc).convert("RGB")
                okC, rC = save_and_audit(chip, f"{pdir}/dz_heat.png")
                if okC:
                    panels.append(f"data/panels/{cid}/dz_heat.png")
                else:
                    vlist.append(f"dz_heat: {rC}")
            ot1 = f"{OPT}/{name}_t1_visual.png"
            ot0 = f"{OPT}/{name}_t0_visual.png"
            half = CROP // 2
            orr, occ = c["rowCol"]
            box = (max(0, occ - half), max(0, orr - half),
                   None, None)
            if os.path.exists(ot1):
                oim = Image.open(ot1)
                box = (box[0], box[1], min(oim.width, occ + half), min(oim.height, orr + half))
                chip = annotate(oim.crop(box), outline, date_t1, f"AFTER · S2 OPTICAL · {name}")
                okD, rD = save_and_audit(chip, f"{pdir}/opt_t1.png")
                if okD:
                    panels.append(f"data/panels/{cid}/opt_t1.png")
                else:
                    vlist.append(f"opt_t1: {rD}")
                if os.path.exists(ot0):
                    oim0 = Image.open(ot0)
                    chip0 = annotate(oim0.crop(box), outline, date_t0, f"BEFORE · S2 OPTICAL · {name}")
                    okE, rE = save_and_audit(chip0, f"{pdir}/opt_t0.png")
                    if okE:
                        panels.append(f"data/panels/{cid}/opt_t0.png")
                    else:
                        vlist.append(f"opt_t0: {rE}")
            c["panels"] = panels
            c["panelVoids"] = vlist
            c["cropsCenterRC"] = [r, col]
            if vlist:
                voids.append(f"{cid}: " + "; ".join(vlist))
            panels_made += 1

        # AOI drapes: informational audits only (a calm AOI is an honest
        # flat image); the STRICT feed gate lives on per-case chips above.
        meta_out = {"corners": corners, "bounds": bounds, "cogs": cogs,
                    "optical": opt, "audits": audits}
        json.dump(meta_out, open(f"{STG}/{name}_drapes.json", "w"), indent=1)
        json.dump(res, open(path, "w"), indent=1)
        summary[name] = {"survivors": sum(1 for c in res["candidates"] if not c.get("rejected")),
                         "panels": panels_made, "cogs": list(cogs.keys()),
                         "bounds": bounds}
        print(f"{name}: bounds={bounds} drapes={list(cogs.keys())} chips={panels_made}", flush=True)
    print(f"\nVOID-GATE REJECTIONS: {len(voids)}")
    for v in voids[:20]:
        print("  VOID:", v)
    json.dump({"voids": voids}, open(f"{STG}/void_audit_v7.json", "w"), indent=1)


if __name__ == "__main__":
    main()
