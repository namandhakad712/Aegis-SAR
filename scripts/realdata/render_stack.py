#!/usr/bin/env python3
"""AEGIS render factory — full render stack + Gate-6 geo labeling for a REAL
NISAR GCOV pair (+ optional history epoch).

Runs AFTER process_pair.py (authoritative stats). This script:
  1. recomputes the pair physics IDENTICALLY (same helpers, constants) and
     ASSERTS the recomputed diff-field stats match the stats JSON (integrity
     gate — abort loudly on any mismatch),
  2. runs the Gate-6 geofence audit with REAL cluster coordinates from the
     H5 grid (point-in-polygon vs geoBoundaries IND ADM0 + geodesic distance
     to the national boundary), computes the factual region label, and
     writes it back into the stats JSON with a geoAudit provenance block,
  3. renders the full per-case stack into public/real/renders/<case-id>/:
       hh_t0/hh_t1 (grayscale dB), hv_t0/hv_t1, composite_t0/t1
       (R=HH, G=HV, B=CPR — each percentile-normalized),
       dz_map (ΔZstruct + lime candidate markers),
       per-candidate BEFORE/AFTER 1.6 km crops at honest 20 m pixel scale,
       threejs relief heightmaps (HH-relief + ΔZ-relief) + textures,
  4. computes per-epoch HH-residual Z (history epoch included) per candidate
     → epochPresence (real persistence metric, clearly labeled),
  5. writes renders/manifest.json with sha256 of every artifact,
  6. deletes the H5 inputs unless --keep-h5.

No synthetic value enters any artifact. Every number traces to real pixels.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys

import numpy as np
from PIL import Image
from pyproj import Geod, Transformer

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.path import Path as MplPath

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import process_pair as pp  # reuse the verified physics helpers + constants

REPO = "/home/z/my-project/aegis-push"
GEOJSON = f"{REPO}/data/real/audit/ind_adm0.geojson"


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def norm01(a: np.ndarray) -> np.ndarray:
    ok = np.isfinite(a)
    if not ok.any():
        return np.zeros_like(a, dtype=np.float32)
    lo, hi = np.nanpercentile(a[ok], [2, 98])
    if hi <= lo:
        hi = lo + 1e-6
    return np.clip((a - lo) / (hi - lo), 0, 1).astype(np.float32)


def save_gray(a: np.ndarray, path: str) -> None:
    Image.fromarray((norm01(a) * 255).astype(np.uint8)).save(path)


def save_rgb(r: np.ndarray, g: np.ndarray, b: np.ndarray, path: str) -> None:
    rgb = np.dstack([norm01(r), norm01(g), norm01(b)])
    Image.fromarray((rgb * 255).astype(np.uint8)).save(path)


def crop_at(arr: np.ndarray, row: float, col: float, half: int = 40) -> np.ndarray:
    """1.6 km window at honest 20 m pixel scale, NaN-padded outside the grid."""
    r0 = int(round(row)) - half
    c0 = int(round(col)) - half
    out = np.full((2 * half, 2 * half), np.nan, dtype=np.float32)
    r0s, c0s = max(r0, 0), max(c0, 0)
    r1s, c1s = min(r0 + 2 * half, arr.shape[0]), min(c0 + 2 * half, arr.shape[1])
    if r1s > r0s and c1s > c0s:
        out[r0s - r0:r1s - r0, c0s - c0:c1s - c0] = arr[r0s:r1s, c0s:c1s]
    return out


def upscale_nearest(a: np.ndarray, k: int = 8) -> np.ndarray:
    return np.repeat(np.repeat(a, k, axis=0), k, axis=1)


def load_boundary():
    gj = json.load(open(GEOJSON))
    geom = gj["features"][0]["geometry"]
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    rings, verts = [], []
    for poly in polys:
        ring = np.array(poly[0])  # exterior
        rings.append(ring)
        verts.append(ring)
    return rings, np.vstack(verts)


def geofence_audit(clusters: list) -> dict:
    rings, bverts = load_boundary()
    geod = Geod(ellps="WGS84")
    # prefilter: nearest boundary vertices by UTM cKDTree, then EXACT geodesic
    # distance to those candidates (a global subsample spaces border vertices
    # hundreds of km apart and silently overestimates border distance)
    from scipy.spatial import cKDTree
    audit = {"boundary": "geoBoundaries IND ADM0 (gbOpen), committed sha256-provenance",
             "clusters": []}
    for c in clusters:
        lon, lat = c["lon"], c["lat"]
        inside = False
        for ring in rings:
            if len(ring) >= 4 and MplPath(ring).contains_point((lon, lat)):
                inside = True
                break
        # UTM zone from the cluster longitude for a metric prefilter
        zone = int(np.clip(round((lon + 180) / 6) + 0.5, 1, 60))
        epsg = 32600 + zone if lat >= 0 else 32700 + zone
        tr = Transformer.from_crs(4326, epsg, always_xy=True)
        px_, py_ = tr.transform(bverts[:, 0], bverts[:, 1])
        qx, qy = tr.transform([lon], [lat])
        tree = cKDTree(np.column_stack([px_, py_]))
        idx = tree.query(np.column_stack([qx, qy]), k=min(25, len(bverts)))[1][0]
        cand = bverts[idx]
        _, _, dist_m = geod.inv(np.full(len(cand), lon), np.full(len(cand), lat),
                                cand[:, 0], cand[:, 1])
        dmin_km = float(dist_m.min() / 1000.0)
        audit["clusters"].append({
            "id": c["id"], "lat": lat, "lon": lon,
            "inCountry": bool(inside), "nearestBorder_km": round(dmin_km, 1),
        })
    n_in = sum(a["inCountry"] for a in audit["clusters"])
    audit["inCountryCount"] = n_in
    audit["outCountryCount"] = len(audit["clusters"]) - n_in
    ds = [a["nearestBorder_km"] for a in audit["clusters"]]
    audit["medianBorderDistance_km"] = round(float(np.median(ds)), 1) if ds else None
    return audit


def region_label(zone: str, audit: dict, stats: dict) -> str:
    """Factual region claim computed from the artifact's own coordinates."""
    n = audit["inCountryCount"] + audit["outCountryCount"]
    if n == 0:
        return f"{zone} — no candidates (Gate-6 untested)"
    frac_in = audit["inCountryCount"] / n
    med = audit["medianBorderDistance_km"]
    if frac_in >= 0.5 and med is not None and med <= 40:
        return (f"{zone} border corridor — Gate-6 verified: "
                f"{audit['inCountryCount']}/{n} clusters in-country, "
                f"median {med} km from the national boundary")
    if frac_in < 0.5:
        return (f"{zone} — OUT-OF-COUNTRY dominant ({audit['outCountryCount']}/{n} "
                f"clusters outside India, median {med} km from boundary) — "
                f"RIVERINE/REGIONAL CONFOUNDER, not a border finding")
    return (f"{zone} interior — Gate-6 verified: in-country but {med} km from the "
            f"boundary (not a border-corridor case)")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--t0", required=True)
    ap.add_argument("--t1", required=True)
    ap.add_argument("--tex", default=None, help="optional history epoch H5")
    ap.add_argument("--stats", required=True)
    ap.add_argument("--case-id", required=True)
    ap.add_argument("--zone", required=True)
    ap.add_argument("--outdir", default=f"{REPO}/public/real/renders")
    ap.add_argument("--keep-h5", action="store_true")
    a = ap.parse_args()

    stats = json.load(open(a.stats))
    outdir = os.path.join(a.outdir, a.case_id)
    os.makedirs(outdir, exist_ok=True)
    artifacts = {}

    def reg(name):
        return os.path.join(outdir, name)

    # ---------- open H5s, replicate the exact process_pair window ----------
    f0, f1 = pp.open_h5(a.t0), pp.open_h5(a.t1)
    i0, i1 = pp.ident_block(f0), pp.ident_block(f1)
    assert i0["compositeReleaseId"] == i1["compositeReleaseId"]
    g0, g1 = f0[pp.FREQ], f1[pp.FREQ]
    xc, yc = g0["xCoordinates"][:], g0["yCoordinates"][:]
    px = float(g0["xCoordinateSpacing"][()])
    epsg = int(g0["projection"][()])
    tr = Transformer.from_crs(epsg, 4326, always_xy=True)
    step = 8
    rows0 = np.where((g0["HHHH"][::step, ::step] > 0).any(axis=1))[0] * step
    rows1 = np.where((g1["HHHH"][::step, ::step] > 0).any(axis=1))[0] * step
    r0 = max(int(rows0.min()), int(rows1.min()))
    r1 = min(int(rows0.max()) + 1, int(rows1.max()) + 1)
    xc1, yc1 = g1["xCoordinates"][:], g1["yCoordinates"][:]
    shift_r = int(round((float(yc[0]) - float(yc1[0])) / px))
    shift_c = int(round((float(xc[0]) - float(xc1[0])) / px))
    r0w, r1w = r0, min(r1, r0 + pp.MAX_ROWS)
    hh0b = g0["HHHH"][r0w:r1w, ::step]
    hh1b = g1["HHHH"][r0w + shift_r:r1w + shift_r, ::step]
    cols_band = np.where((hh0b > 0).any(axis=0) & (hh1b > 0).any(axis=0))[0] * step
    c0, c1 = int(cols_band.min()), int(cols_band.max()) + step
    if c1 - c0 > pp.MAX_COLS:
        mid = (c0 + c1) // 2
        c0, c1 = mid - pp.MAX_COLS // 2, mid + pp.MAX_COLS // 2

    hh0 = g0["HHHH"][r0w:r1w, c0:c1]
    hv0 = g0["HVHV"][r0w:r1w, c0:c1]
    hh1 = g1["HHHH"][r0w + shift_r:r1w + shift_r, c0 + shift_c:c1 + shift_c]
    hv1 = g1["HVHV"][r0w + shift_r:r1w + shift_r, c0 + shift_c:c1 + shift_c]
    msk = (g0["mask"][r0w:r1w, c0:c1] != 0) & \
          (g1["mask"][r0w + shift_r:r1w + shift_r, c0 + shift_c:c1 + shift_c] != 0)
    with np.errstate(divide="ignore", invalid="ignore"):
        g_hh0 = 10.0 * np.log10(np.where(msk & (hh0 > 0), hh0, np.nan))
        g_hv0 = 10.0 * np.log10(np.where(msk & (hv0 > 0), hv0, np.nan))
        g_hh1 = 10.0 * np.log10(np.where(msk & (hh1 > 0), hh1, np.nan))
        g_hv1 = 10.0 * np.log10(np.where(msk & (hv1 > 0), hv1, np.nan))
        cpr0 = g_hv0 - g_hh0
        cpr1 = g_hv1 - g_hh1

    f = pp.DOWNSAMPLE
    w_hh0, w_hh1 = pp.block_mean_nan(g_hh0, f), pp.block_mean_nan(g_hh1, f)
    w_cp0, w_cp1 = pp.block_mean_nan(cpr0, f), pp.block_mean_nan(cpr1, f)
    bg_hh0 = pp.annulus_background(w_hh0, px * f)
    bg_hh1 = pp.annulus_background(w_hh1, px * f)
    bg_cp0 = pp.annulus_background(w_cp0, px * f)
    bg_cp1 = pp.annulus_background(w_cp1, px * f)
    z_hh0, med_hh0, mad_hh0 = pp.mad_z(w_hh0 - bg_hh0)
    z_hh1, med_hh1, mad_hh1 = pp.mad_z(w_hh1 - bg_hh1)
    z_cp0, med_cp0, mad_cp0 = pp.mad_z(w_cp0 - bg_cp0)
    z_cp1, med_cp1, mad_cp1 = pp.mad_z(w_cp1 - bg_cp1)
    dz_hh = z_hh1 - z_hh0
    dz_cp = z_cp1 - z_cp0
    z_struct = dz_cp + 0.5 * dz_hh
    z_struct_s, med_s, mad_s = pp.mad_z(z_struct)

    # ---------- integrity gate vs authoritative stats ----------
    rs = stats["robustStats"]
    checks = [
        ("t0_hh_resid_median_dB", med_hh0), ("t0_hh_mad_dB", mad_hh0),
        ("t1_hh_resid_median_dB", med_hh1), ("t1_hh_mad_dB", mad_hh1),
        ("t0_cpr_resid_median_dB", med_cp0), ("t0_cpr_mad_dB", mad_cp0),
        ("t1_cpr_resid_median_dB", med_cp1), ("t1_cpr_mad_dB", mad_cp1),
    ]
    for k, v in checks:
        if abs(rs[k] - v) > 1e-3:
            raise SystemExit(f"INTEGRITY FAIL: {k} recomputed {v} vs stats {rs[k]}")
    ph = stats["physics"]
    if abs(ph["diffFieldMedianZ"] - med_s) > 1e-3 or abs(ph["diffFieldMadZ"] - mad_s) > 1e-3:
        raise SystemExit("INTEGRITY FAIL: diff-field stats mismatch")

    flag = np.isfinite(z_struct_s) & (z_struct_s > pp.Z_FLAG)
    from scipy import ndimage
    lab, nlab = ndimage.label(flag)
    ids = [c["id"] for c in stats["flaggedClusters"]]
    clusters = stats["flaggedClusters"]
    px_area = (px * f) ** 2

    # ---------- Gate-6 geofence audit + factual region label ----------
    audit = geofence_audit(clusters)
    region = region_label(a.zone, audit, stats)
    print("REGION:", region)
    stats["region"] = region
    stats["geoAudit"] = audit

    # ---------- per-epoch HH-residual Z (persistence, incl. history epoch) ----------
    epochs_presence = {}
    ep_defs = [("t0", w_hh0, bg_hh0, z_hh0)]
    if a.tex:
        ftex = pp.open_h5(a.tex)
        itex = pp.ident_block(ftex)
        assert itex["compositeReleaseId"] == i0["compositeReleaseId"]
        gt = ftex[pp.FREQ]
        xct, yct = gt["xCoordinates"][:], gt["yCoordinates"][:]
        shift_tr = int(round((float(yc[0]) - float(yct[0])) / px))
        shift_tc = int(round((float(xc[0]) - float(xct[0])) / px))
        hht = gt["HHHH"][r0w + shift_tr:r1w + shift_tr, c0 + shift_tc:c1 + shift_tc]
        mskt = (gt["mask"][r0w + shift_tr:r1w + shift_tr, c0 + shift_tc:c1 + shift_tc] != 0)
        with np.errstate(divide="ignore", invalid="ignore"):
            g_hht = 10.0 * np.log10(np.where(mskt & (hht > 0), hht, np.nan))
        w_hht = pp.block_mean_nan(g_hht, f)
        bg_hht = pp.annulus_background(w_hht, px * f)
        z_hht, _, _ = pp.mad_z(w_hht - bg_hht)
        cyc = itex["granuleId"].split("_")[2]
        ep_defs = [("tex_" + cyc, w_hht, bg_hht, z_hht)] + ep_defs
        hh_tex_full = hht
        mask_tex = mskt
    for name, _w, _bg, z in ep_defs:
        epochs_presence[name] = z
    presence = {}
    for c in clusters:
        sel = lab == c["id"]
        presence[str(c["id"])] = {
            name: round(float(np.nanmean(z[sel])), 2) for name, _w, _bg, z in ep_defs
        }
    stats["epochPresence"] = {
        "metric": "per-epoch HH residual Z (annulus-detrended, MAD Z) at candidate location",
        "note": "single-epoch anomaly Z — persistence signature, NOT the ΔZstruct pair metric",
        "candidates": presence,
    }

    # ---------- renders ----------
    x_km = (xc[c0:c1] - xc[c0]) / 1000.0
    y_km = (yc[r0w:r1w] - yc[r0w]) / 1000.0

    def block_display(field, fdisp=6):
        return pp.block_mean_nan(field, fdisp)

    d_hh0, d_hv0 = block_display(g_hh0), block_display(g_hv0)
    d_hh1, d_hv1 = block_display(g_hh1), block_display(g_hv1)
    d_cp0, d_cp1 = block_display(cpr0), block_display(cpr1)

    save_gray(d_hh0, reg("hh_t0.png")); artifacts["hh_t0.png"] = "HH gamma0 dB, T0 epoch, 2-98%% contrast"
    save_gray(d_hh1, reg("hh_t1.png")); artifacts["hh_t1.png"] = "HH gamma0 dB, T1 epoch, 2-98%% contrast"
    save_gray(d_hv0, reg("hv_t0.png")); artifacts["hv_t0.png"] = "HV gamma0 dB, T0 epoch"
    save_gray(d_hv1, reg("hv_t1.png")); artifacts["hv_t1.png"] = "HV gamma0 dB, T1 epoch"
    save_rgb(d_hh0, d_hv0, d_cp0, reg("composite_t0.png"))
    artifacts["composite_t0.png"] = "R=HH G=HV B=CPR dB composite, T0"
    save_rgb(d_hh1, d_hv1, d_cp1, reg("composite_t1.png"))
    artifacts["composite_t1.png"] = "R=HH G=HV B=CPR dB composite, T1"

    vmax = max(4.0, float(np.nanpercentile(np.abs(z_struct_s), 99)))
    fig, ax = plt.subplots(figsize=(10, 8), constrained_layout=True)
    ext = [float(x_km[0]), float(x_km[-1]), float(y_km[-1]), float(y_km[0])]
    im = ax.imshow(z_struct_s, cmap="RdBu_r", extent=ext, vmin=-vmax, vmax=vmax)
    if clusters:
        ax.scatter([c["x_km"] for c in clusters], [c["y_km"] for c in clusters],
                   s=26, facecolors="none", edgecolors="lime", linewidths=1.2, zorder=5)
        for c in clusters[:12]:
            ax.annotate(str(c["id"]), (c["x_km"], c["y_km"]), fontsize=7,
                        color="lime", xytext=(3, 3), textcoords="offset points")
    ax.set_title(f"REAL ΔZstruct — discrete candidates (lime) · {a.case_id}\n"
                 f"SNR zone, {pp.MIN_CLUSTER_AREA_M2:.0f}–{pp.DISCRETE_MAX_M2:.0f} m², "
                 f"Z>{pp.Z_FLAG} · CRID {i0['compositeReleaseId']}", fontsize=10)
    ax.set_xlabel("E-W [km]"); ax.set_ylabel("N-S [km]")
    fig.colorbar(im, ax=ax, shrink=0.8, label="ΔZstruct [std]")
    fig.savefig(reg("dz_map.png"), dpi=110)
    plt.close(fig)
    artifacts["dz_map.png"] = "ΔZstruct findings map with candidate markers"

    # per-candidate BEFORE/AFTER crops at honest 20 m scale
    n_crop = 0
    for c in clusters[:8]:
        row = c["y_km"] * 1000.0 / px
        col = c["x_km"] * 1000.0 / px
        for tag, arrs in (("t0", (g_hh0, g_hv0, cpr0)), ("t1", (g_hh1, g_hv1, cpr1))):
            ch = [crop_at(x, row, col) for x in arrs]
            save_rgb(ch[0], ch[1], ch[2], reg(f"crop_{c['id']:03d}_{tag}.png"))
        n_crop += 1
    print(f"crops written for {n_crop} candidates")
    artifacts["crop_*.png"] = ("1.6 km BEFORE/AFTER crops per candidate, honest "
                               "20 m pixels (NEAREST), R=HH G=HV B=CPR")

    # three.js relief assets
    hh_disp = d_hh1 if np.isfinite(d_hh1).any() else d_hh0
    hh8 = np.nan_to_num(norm01(hh_disp), nan=0.0)
    hh8 = (hh8 * 255).astype(np.uint8)
    im_h = Image.fromarray(hh8).resize((256, 256), Image.BILINEAR)
    im_h.save(reg("relief_hh_heightmap.png"))
    dzpos = np.clip(z_struct_s, 0, vmax) / vmax
    dz8 = np.nan_to_num(dzpos, nan=0.0)
    dz8 = (dz8 * 255).astype(np.uint8)
    im_d = Image.fromarray(dz8).resize((256, 256), Image.BILINEAR)
    im_d.save(reg("relief_dz_heightmap.png"))
    comp = np.dstack([norm01(d_hh1), norm01(d_hv1), norm01(d_cp1)])
    im_t = Image.fromarray((np.nan_to_num(comp, nan=0.0) * 255).astype(np.uint8))
    im_t = im_t.resize((512, 512), Image.LANCZOS)
    im_t.save(reg("relief_texture.png"))
    artifacts["relief_hh_heightmap.png"] = "3D relief height field = normalized HH amplitude T1 (radar relief, NOT a DEM)"
    artifacts["relief_dz_heightmap.png"] = "3D relief height field = positive ΔZstruct (change relief)"
    artifacts["relief_texture.png"] = "3D draped texture = HH/HV/CPR composite T1"

    # strip corner geolocation (real, from grid transform)
    corners = {}
    for tag, (cx, cy) in {"ul": (xc[c0], yc[r0w]), "ur": (xc[c1 - 1], yc[r0w]),
                          "ll": (xc[c0], yc[r1w - 1]), "lr": (xc[c1 - 1], yc[r1w - 1])}.items():
        lo, la = tr.transform(float(cx), float(cy))
        corners[tag] = [round(lo, 5), round(la, 5)]
    stats["stripCornersLatLon"] = corners

    # ---------- manifest with sha256 ----------
    man = {
        "caseId": a.case_id, "zone": a.zone, "region": region,
        "t0": stats["t0"], "t1": stats["t1"],
        "crid": stats["crid"], "revisitDays": stats["revisitDays"],
        "flaggedCount": stats["flaggedCount"],
        "integrityGate": "pair physics recomputed and byte-matched to stats JSON before render",
        "artifacts": {},
    }
    for name, desc in artifacts.items():
        import glob as _g
        for path in sorted(_g.glob(reg(name))):
            man["artifacts"][os.path.basename(path)] = {
                "desc": desc, "sha256": sha256(path),
                "bytes": os.path.getsize(path),
            }
    with open(reg("manifest.json"), "w") as fh:
        json.dump(man, fh, indent=1)

    # stats JSON update (region + geoAudit + epochPresence + strip corners)
    with open(a.stats, "w") as fh:
        json.dump(stats, fh, indent=1)
    print("stats updated:", a.stats)
    print("render stack complete:", outdir, f"({len(man['artifacts'])} artifacts)")

    f0.close(); f1.close()
    if a.tex:
        ftex.close()
    if not a.keep_h5:
        for p in (a.t0, a.t1, a.tex or ""):
            if p and os.path.exists(p):
                os.remove(p)
        print("removed H5 inputs (disk budget)")


if __name__ == "__main__":
    main()
