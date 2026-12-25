#!/usr/bin/env python3
"""AEGIS pair engine on STAGED single-epoch feature grids (full-frame era).

Two (or three) staged npz grids (stage_epoch.py) -> window intersection ->
2-4 km annulus detrend -> MAD Z -> difference field re-standardization ->
Z>3 clusters -> SNR/regime separation -> Gate-6 geofence audit -> deterministic
classification -> full render stack -> stats JSON + render manifest.

Physics is the same sequence as process_pair.py (helpers imported from it),
applied to block-mean grids that are deterministic transformations of the
real H5 pixels. Deviation vs process_pair.py (documented in stats JSON):
  - full-frame products (4.4-7 GiB) cannot co-exist on the sandbox disk, so
    epochs are staged one at a time;
  - the window is chosen geospatially: the intersection of both epochs'
    acquired extents, clipped to the 300x360-block analysis window that
    maximizes overlap with the REAL national-boundary corridor (Gate-6
    boundary, geodesic distance <= WINDOW_CORRIDOR_KM);
  - sub-block residual grid offset (< 1 block = 200 m) is rounded, recorded,
    and covered by the annulus detrend.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from datetime import datetime

import numpy as np
from pyproj import Geod, Transformer
from scipy import ndimage

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import process_pair as pp
import render_stack as rs
import classify as cl

REPO = "/home/z/my-project/aegis-push"
WINDOW_ROWS_BLK = 300   # 300 x 200 m = 60 km along-track
WINDOW_COLS_BLK = 360   # 360 x 200 m = 72 km cross-track
CORRIDOR_KM = 25.0


TARGET_BLOCK_M = 200.0  # analysis block scale — matches seg-009 physics regime


def load_epoch(npz_path: str) -> dict:
    z = np.load(npz_path, allow_pickle=False)
    ep = {
        "hh": z["hh_blk"], "hv": z["hv_blk"], "valid": z["valid_blk"],
        "looks": z["looks_blk"], "xc": z["xc"], "yc": z["yc"],
        "px": float(z["px"]), "epsg": int(z["epsg"]),
        "r_first": int(z["r_first"]), "c_first": int(z["c_first"]),
        "f_blk": int(z["f_blk"]),
    }
    # the disseminator moved to 10 m products: staged 10-px blocks are 100 m.
    # Re-block deterministically to the 200 m analysis scale the verified
    # physics constants and classifier thresholds were derived on.
    block_m = ep["px"] * ep["f_blk"]
    if block_m < TARGET_BLOCK_M - 1e-6:
        k = int(round(TARGET_BLOCK_M / block_m))
        if k >= 2:
            for key in ("hh", "hv", "valid", "looks"):
                ep[key] = pp.block_mean_nan(ep[key], k)
            ep["r_first"] += 0  # absolute origin unchanged; f_blk doubles
            ep["f_blk"] = ep["f_blk"] * k
            print(f"re-blocked {npz_path.split('/')[-1]} x{k} -> block "
                  f"{ep['px'] * ep['f_blk']:.0f} m")
    return ep


def corridor_mask_grid(ep: dict, border_xy) -> np.ndarray:
    """Boolean block grid: block-center within CORRIDOR_KM of the boundary.

    Exact: the boundary is cropped to the frame vicinity (all vertices within
    150 km of the frame bbox, transformed to the grid UTM) and queried with a
    cKDTree — a global subsample spaces border vertices hundreds of km apart
    and misses the corridor entirely (found by the SMOKE_TEST dry run)."""
    tr = Transformer.from_crs(4326, ep["epsg"], always_xy=True)
    nb_r, nb_c = ep["hh"].shape
    cx = ep["xc"][0] + (ep["c_first"] + (np.arange(nb_c) + 0.5) * ep["f_blk"]) * ep["px"]
    cy = ep["yc"][0] + (ep["r_first"] + (np.arange(nb_r) + 0.5) * ep["f_blk"]) * ep["px"]
    XX, YY = np.meshgrid(cx, cy)
    x_lo, x_hi = XX.min() - 150_000, XX.max() + 150_000
    y_lo, y_hi = YY.min() - 150_000, YY.max() + 150_000
    bx, by = tr.transform(border_xy[:, 0], border_xy[:, 1])
    keep = (bx >= x_lo) & (bx <= x_hi) & (by >= y_lo) & (by <= y_hi)
    bx, by = bx[keep], by[keep]
    if len(bx) == 0:
        return np.zeros((nb_r, nb_c), dtype=bool)
    from scipy.spatial import cKDTree
    tree = cKDTree(np.column_stack([bx, by]))
    mask = np.zeros((nb_r, nb_c), dtype=bool)
    for i in range(nb_r):  # per-row queries keep memory flat
        d, _ = tree.query(np.column_stack([XX[i], YY[i]]), k=1)
        mask[i] = d <= CORRIDOR_KM * 1000.0
    return mask


def choose_window(epochs: list, border_xy) -> dict:
    """Intersection of acquired extents, clipped to the corridor-overlapping
    analysis window (in absolute grid meters)."""
    e0 = epochs[0]
    f = e0["f_blk"]
    # acquired extents in absolute grid meters per epoch
    exts = []
    for ep in epochs:
        nb_r, nb_c = ep["hh"].shape
        y0 = ep["yc"][0] + ep["r_first"] * ep["px"]
        y1 = ep["yc"][0] + (ep["r_first"] + nb_r * f) * ep["px"]
        x0 = ep["xc"][0] + ep["c_first"] * ep["px"]
        x1 = ep["xc"][0] + (ep["c_first"] + nb_c * f) * ep["px"]
        exts.append((x0, x1, y0, y1))
    X0 = max(e[0] for e in exts); X1 = min(e[1] for e in exts)
    Y0 = max(e[2] for e in exts); Y1 = min(e[3] for e in exts)
    if X1 <= X0 or Y1 <= Y0:
        raise SystemExit("no intersection between staged epochs")

    # corridor score grid on e0 ARRAY blocks (centers include r_first/c_first)
    cmask = corridor_mask_grid(e0, border_xy)
    nb_r, nb_c = e0["hh"].shape
    bx0 = ((X0 - e0["xc"][0]) / ep_px(e0) - e0["c_first"]) / f
    bx1 = ((X1 - e0["xc"][0]) / ep_px(e0) - e0["c_first"]) / f
    by0 = ((Y0 - e0["yc"][0]) / ep_px(e0) - e0["r_first"]) / f
    by1 = ((Y1 - e0["yc"][0]) / ep_px(e0) - e0["r_first"]) / f
    r0 = max(0, int(np.floor(by0))); r1 = min(nb_r, int(np.ceil(by1)))
    c0 = max(0, int(np.floor(bx0))); c1 = min(nb_c, int(np.ceil(bx1)))
    if r1 - r0 < 4 or c1 - c0 < 4:
        raise SystemExit("intersection band too small")

    W_r = min(WINDOW_ROWS_BLK, r1 - r0)
    W_c = min(WINDOW_COLS_BLK, c1 - c0)
    # window score = corridor cells (validity handled by the acquired-extent
    # band and the per-epoch NaN-aware physics downstream)
    cint = cmask[r0:r1, c0:c1]
    rowsum = np.concatenate([[0], np.cumsum(cint.sum(axis=1))])
    colsum = np.concatenate([[0], np.cumsum(cint.sum(axis=0))])
    n_a = (r1 - r0) - W_r + 1
    n_b = (c1 - c0) - W_c + 1
    sR = rowsum[W_r:] - rowsum[:-W_r] if len(rowsum) > W_r else np.array([0])
    sC = colsum[W_c:] - colsum[:-W_c] if len(colsum) > W_c else np.array([0])
    total = np.add.outer(sR, sC)
    if total.max() == 0:
        # no corridor inside the strip (CMR bbox matches are loose for
        # 343 km frames): center the window on the intersection instead —
        # Gate-6 will judge the candidates from real coordinates later
        a, b = n_a // 2, n_b // 2
        print("no corridor overlap in strip — window centered (Gate-6 will audit)")
    else:
        a, b = np.unravel_index(np.argmax(total), total.shape)
    win = {"r0_blk": r0 + int(a), "r1_blk": r0 + int(a) + W_r,
           "c0_blk": c0 + int(b), "c1_blk": c0 + int(b) + W_c}
    win["corridorBlocks"] = int(cint[win["r0_blk"] - r0:win["r1_blk"] - r0,
                                     win["c0_blk"] - c0:win["c1_blk"] - c0].sum())
    win["validFrac"] = round(float(
        (e0["valid"][win["r0_blk"]:win["r1_blk"], win["c0_blk"]:win["c1_blk"]] > 0.5).mean()), 3)
    win["intersectionBlocks"] = int((r1 - r0) * (c1 - c0))
    # absolute-meter window origin (array blocks of e0 -> absolute meters)
    win["X0"] = e0["xc"][0] + (e0["c_first"] + win["c0_blk"] * f) * ep_px(e0)
    win["Y0"] = e0["yc"][0] + (e0["r_first"] + win["r0_blk"] * f) * ep_px(e0)
    return win


def ep_px(ep: dict) -> float:
    return ep["px"]


def slice_epoch(ep: dict, win: dict):
    """Slice an epoch's block grids to the absolute window (shift-proof).

    The staged arrays start at each epoch's ACQUIRED corner (r_first/c_first
    in grid pixels), not at the grid origin: block b of the array covers
    absolute rows r_first + b*f .. so the array index for an absolute window
    is (Y_abs - yc0)/(px*f) - r_first/f, with the sub-block residual recorded."""
    f = ep["f_blk"]
    cb = int(round((win["X0"] - ep["xc"][0]) / (ep_px(ep) * f) - ep["c_first"] / f))
    rb = int(round((win["Y0"] - ep["yc"][0]) / (ep_px(ep) * f) - ep["r_first"] / f))
    nb_r, nb_c = ep["hh"].shape
    W_r = win["r1_blk"] - win["r0_blk"]
    W_c = win["c1_blk"] - win["c0_blk"]
    if rb < 0 or cb < 0 or rb + W_r > nb_r or cb + W_c > nb_c:
        raise SystemExit(f"window out of epoch range: rb={rb} cb={cb} grid {nb_r}x{nb_c}")
    sub = {
        "hh": ep["hh"][rb:rb + W_r, cb:cb + W_c],
        "hv": ep["hv"][rb:rb + W_r, cb:cb + W_c],
        "valid": ep["valid"][rb:rb + W_r, cb:cb + W_c],
        "looks": ep["looks"][rb:rb + W_r, cb:cb + W_c],
    }
    # residual sub-block offset (m) — honest record
    res_x = (win["X0"] - ep["xc"][0]) - ep["c_first"] * ep_px(ep) - cb * ep_px(ep) * f
    res_y = (win["Y0"] - ep["yc"][0]) - ep["r_first"] * ep_px(ep) - rb * ep_px(ep) * f
    sub["residual_offset_m"] = [round(res_x, 1), round(res_y, 1)]
    return sub


def pair_fields(s0: dict, s1: dict, px_m: float) -> dict:
    """The exact process_pair physics on window block grids."""
    with np.errstate(divide="ignore", invalid="ignore"):
        pass  # fields already in dB
    f = pp.DOWNSAMPLE  # block scale equals f_blk*px in stage; annulus uses px*f
    block_m = 200.0
    w_hh0, w_hh1 = s0["hh"], s1["hh"]
    w_hv0, w_hv1 = s0["hv"], s1["hv"]
    w_cp0 = w_hv0 - w_hh0
    w_cp1 = w_hv1 - w_hh1
    valid = (s0["valid"] > 0.5) & (s1["valid"] > 0.5)
    w_hh0 = np.where(valid, w_hh0, np.nan)
    w_hh1 = np.where(valid, w_hh1, np.nan)
    w_cp0 = np.where(valid, w_cp0, np.nan)
    w_cp1 = np.where(valid, w_cp1, np.nan)

    bg_hh0 = pp.annulus_background(w_hh0, block_m)
    bg_hh1 = pp.annulus_background(w_hh1, block_m)
    bg_cp0 = pp.annulus_background(w_cp0, block_m)
    bg_cp1 = pp.annulus_background(w_cp1, block_m)
    z_hh0, med_hh0, mad_hh0 = pp.mad_z(w_hh0 - bg_hh0)
    z_hh1, med_hh1, mad_hh1 = pp.mad_z(w_hh1 - bg_hh1)
    z_cp0, med_cp0, mad_cp0 = pp.mad_z(w_cp0 - bg_cp0)
    z_cp1, med_cp1, mad_cp1 = pp.mad_z(w_cp1 - bg_cp1)
    dz_hh = z_hh1 - z_hh0
    dz_cp = z_cp1 - z_cp0
    z_struct = dz_cp + 0.5 * dz_hh
    z_struct_s, med_s, mad_s = pp.mad_z(z_struct)
    return {
        "w_hh0": w_hh0, "w_hh1": w_hh1, "w_hv0": w_hv0, "w_hv1": w_hv1,
        "w_cp0": w_cp0, "w_cp1": w_cp1, "valid": valid,
        "z_hh0": z_hh0, "z_hh1": z_hh1, "z_cp0": z_cp0, "z_cp1": z_cp1,
        "dz_hh": dz_hh, "dz_cp": dz_cp, "z_struct_s": z_struct_s,
        "meds": {"t0_hh": med_hh0, "t1_hh": med_hh1, "t0_cpr": med_cp0,
                 "t1_cpr": med_cp1, "diff": med_s},
        "mads": {"t0_hh": mad_hh0, "t1_hh": mad_hh1, "t0_cpr": mad_cp0,
                 "t1_cpr": mad_cp1, "diff": mad_s},
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--t0", required=True, help="staged npz (older epoch)")
    ap.add_argument("--t1", required=True, help="staged npz (newer epoch)")
    ap.add_argument("--tex", default=None, help="staged npz history epoch")
    ap.add_argument("--case-id", required=True)
    ap.add_argument("--zone", required=True)
    ap.add_argument("--outdir", default=f"{REPO}/public/real/renders")
    ap.add_argument("--cases-dir", default=f"{REPO}/data/real/cases")
    ap.add_argument("--stats-only", action="store_true",
                    help="skip renders (fast audit pass)")
    a = ap.parse_args()

    e0, e1 = load_epoch(a.t0), load_epoch(a.t1)
    assert e0["epsg"] == e1["epsg"] and abs(e0["px"] - e1["px"]) < 1e-6
    assert e0["f_blk"] == e1["f_blk"], "staged epochs must share the block scale"
    assert abs(e0["px"] * e0["f_blk"] - 200.0) < 1e-6, \
        f"analysis block must be 200 m after re-block (got {e0['px'] * e0['f_blk']} m)"
    # per-cycle acquired extents legitimately differ on full frames — grids
    # are mapped through absolute meters in slice_epoch, never by raw index

    # real boundary polyline (lon,lat)
    import json as _json
    gj = _json.load(open(rs.GEOJSON))
    geom = gj["features"][0]["geometry"]
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    border_xy = np.vstack([np.array(p[0]) for p in polys])

    win = choose_window([e0, e1], border_xy)
    print("window:", win)
    s0, s1 = slice_epoch(e0, win), slice_epoch(e1, win)
    print("residual offsets:", s0["residual_offset_m"], s1["residual_offset_m"])
    F = pair_fields(s0, s1, e0["px"] * e0["f_blk"])

    flag = np.isfinite(F["z_struct_s"]) & (F["z_struct_s"] > pp.Z_FLAG)
    lab, nlab = ndimage.label(flag)
    snr_zone = np.isfinite(F["w_hh0"]) & np.isfinite(F["w_hh1"]) & \
        (F["w_hh0"] > pp.SNR_FLOOR_DB) & (F["w_hh1"] > pp.SNR_FLOOR_DB)
    block_m = e0["px"] * e0["f_blk"]
    px_area = block_m ** 2

    tr = Transformer.from_crs(e0["epsg"], 4326, always_xy=True)
    nb_r, nb_c = F["z_struct_s"].shape
    cxs = e0["xc"][0] + (win["c0_blk"] + np.arange(nb_c) + 0.5) * block_m
    cys = e0["yc"][0] + (win["r0_blk"] + np.arange(nb_r) + 0.5) * block_m

    clusters, regime_patches, lowsnr_count, lowsnr_area = [], [], 0, 0.0
    for ci in range(1, nlab + 1):
        sel = lab == ci
        n = int(sel.sum())
        area = n * px_area
        if area < pp.MIN_CLUSTER_AREA_M2:
            continue
        rows_i, cols_i = np.where(sel)
        cr, cc = float(rows_i.mean()), float(cols_i.mean())
        lon, lat = tr.transform(float(cxs[int(cc)]), float(cys[int(cr)]))
        entry = {
            "id": ci, "area_m2": round(area, 1), "pixels_100m": n,
            "lat": round(lat, 5), "lon": round(lon, 5),
            "x_km": round((float(cxs[int(cc)]) - cxs[0]) / 1000.0, 3),
            "y_km": round((float(cys[int(cr)]) - cys[-1]) / 1000.0, 3),
            "mean_dHH_dB": round(float(np.nanmean(F["dz_hh"][sel])), 3),
            "mean_dCPR_dB": round(float(np.nanmean(F["dz_cp"][sel])), 3),
            "mean_Zstruct_std": round(float(np.nanmean(F["z_struct_s"][sel])), 2),
            "mean_dHH_dB_true": round(float(np.nanmean((F["w_hh1"] - F["w_hh0"])[sel])), 3),
            "mean_dCPR_dB_true": round(float(np.nanmean((F["w_cp1"] - F["w_cp0"])[sel])), 3),
            "bboxRows_blk": int(rows_i.max() - rows_i.min() + 1),
            "bboxCols_blk": int(cols_i.max() - cols_i.min() + 1),
            "fillRatio": round(n / max(1.0, float((rows_i.max() - rows_i.min() + 1)
                                                   * (cols_i.max() - cols_i.min() + 1))), 3),
        }
        if not bool(snr_zone[int(cr), int(cc)]):
            lowsnr_count += 1; lowsnr_area += area
        elif area > pp.DISCRETE_MAX_M2:
            regime_patches.append(entry)
        else:
            clusters.append(entry)
    clusters.sort(key=lambda d: -d["mean_Zstruct_std"])
    regime_patches.sort(key=lambda d: -d["area_m2"])
    print(f"discrete candidates: {len(clusters)} | regime: {len(regime_patches)} | "
          f"low-SNR excluded: {lowsnr_count}")

    # epoch presence (persistence signature) — history epoch optional
    ep_presence_defs = []
    if a.tex:
        et = load_epoch(a.tex)
        st = slice_epoch(et, win)
        with np.errstate(invalid="ignore"):
            w_cp_t = np.where(st["valid"] > 0.5, st["hv"] - st["hh"], np.nan)
        w_hh_t = np.where(st["valid"] > 0.5, st["hh"], np.nan)
        bg_t = pp.annulus_background(w_hh_t, block_m)
        z_hh_t, _, _ = pp.mad_z(w_hh_t - bg_t)
        cyc_t = os.path.basename(a.tex).split("_c")[-1].split(".")[0]
        ep_presence_defs.append((f"c{int(cyc_t):03d}", z_hh_t))
    ep_presence_defs.append(("c" + os.path.basename(a.t0).split("_c")[-1].split(".")[0].lstrip("0").zfill(3), F["z_hh0"]))
    ep_presence_defs.append(("c" + os.path.basename(a.t1).split("_c")[-1].split(".")[0].lstrip("0").zfill(3), F["z_hh1"]))
    presence = {}
    for c in clusters:
        sel = lab == c["id"]
        presence[str(c["id"])] = {name: round(float(np.nanmean(z[sel])), 2)
                                  for name, z in ep_presence_defs}

    # Gate-6 audit + factual region label + per-candidate embed
    audit = rs.geofence_audit(clusters)
    stats = {
        "source": "REAL NASA-ISRO NISAR L2 GCOV (ASF distribution, CMR C3622241360-ASF)",
        "pipeline": "staged_fullframe_v1 (single-epoch staging; pair math on 200 m block grids)",
        "blockScaleM": block_m,
        "window": {**win, "residualOffsetM_t0": s0["residual_offset_m"],
                   "residualOffsetM_t1": s1["residual_offset_m"]},
        "region": None, "band": "L",
        "t0": {"granuleId": _meta_of(a.t0)["granuleId"],
               "utc": _meta_of(a.t0)["zeroDopplerStartTime"]},
        "t1": {"granuleId": _meta_of(a.t1)["granuleId"],
               "utc": _meta_of(a.t1)["zeroDopplerStartTime"]},
        "crid": e0_mata_crid(a),
        "revisitDays": round((datetime.fromisoformat(_meta_of(a.t1)["zeroDopplerStartTime"].split(".")[0])
                              - datetime.fromisoformat(_meta_of(a.t0)["zeroDopplerStartTime"].split(".")[0])
                              ).total_seconds() / 86400.0, 2),
        "jointObservation": None,
        "grid": {"rows": nb_r, "cols": nb_c, "blockM": block_m, "epsg": e0["epsg"]},
        "validBlocks": int(F["valid"].sum()),
        "meanNumberOfLooks": round(float(np.nanmean(s0["looks"][F["valid"]])), 2),
        "robustStats": {
            "t0_hh_resid_median_dB": round(F["meds"]["t0_hh"], 4),
            "t0_hh_mad_dB": round(F["mads"]["t0_hh"], 4),
            "t1_hh_resid_median_dB": round(F["meds"]["t1_hh"], 4),
            "t1_hh_mad_dB": round(F["mads"]["t1_hh"], 4),
            "t0_cpr_resid_median_dB": round(F["meds"]["t0_cpr"], 4),
            "t0_cpr_mad_dB": round(F["mads"]["t0_cpr"], 4),
            "t1_cpr_resid_median_dB": round(F["meds"]["t1_cpr"], 4),
            "t1_cpr_mad_dB": round(F["mads"]["t1_cpr"], 4),
        },
        "physics": {
            "zStruct": "dZ_CPR + 0.5*dZ_HH, re-standardized by the difference field's own MAD",
            "diffFieldMedianZ": round(F["meds"]["diff"], 4),
            "diffFieldMadZ": round(F["mads"]["diff"], 4),
            "annulus_m": [pp.RING_INNER_M, pp.RING_OUTER_M], "zFlag": pp.Z_FLAG,
            "minClusterArea_m2": pp.MIN_CLUSTER_AREA_M2,
        },
        "flaggedClusters": clusters,
        "flaggedCount": len(clusters),
        "flaggedAreaTotal_m2": round(sum(c["area_m2"] for c in clusters), 1),
        "regimeSeparation": {
            "median_dCPR_dB": round(float(np.nanmedian(F["dz_cp"])), 3),
            "median_dHH_dB": round(float(np.nanmedian(F["dz_hh"])), 3),
            "broadPatchCount": len(regime_patches),
            "broadPatchAreaTotal_m2": round(sum(p["area_m2"] for p in regime_patches), 1),
            "lowSnrFlagCount": lowsnr_count,
            "lowSnrFlagArea_m2": round(lowsnr_area, 1),
            "snrFloorDb": pp.SNR_FLOOR_DB, "discreteMax_m2": pp.DISCRETE_MAX_M2,
        },
        "geoAudit": audit,
        "epochPresence": {
            "metric": "per-epoch HH residual Z (annulus-detrended, MAD Z) at candidate location",
            "note": "single-epoch anomaly Z — persistence signature, NOT the ΔZstruct pair metric",
            "candidates": presence,
        },
    }
    region = rs.region_label(a.zone, audit, stats)
    stats["region"] = region
    print("REGION:", region)

    # window corner geolocation (real, from grid transform)
    corners = {}
    for tag, (cxx, cyy) in {
        "ul": (cxs[0], cys[0]), "ur": (cxs[-1], cys[0]),
        "ll": (cxs[0], cys[-1]), "lr": (cxs[-1], cys[-1])}.items():
        lo, la = tr.transform(float(cxx), float(cyy))
        corners[tag] = [round(lo, 5), round(la, 5)]
    stats["stripCornersLatLon"] = corners

    # deterministic classification (importable API)
    try:
        classified = cl.classify_stats(stats)
        stats["classificationMeta"] = classified.get("classificationMeta")
        stats["flaggedClusters"] = classified["flaggedClusters"]
        stats["militaryFindingCount"] = classified.get("militaryFindingCount", 0)
        clusters = stats["flaggedClusters"]  # keep the local view classified
        print("classification:",
              {k: v for k, v in (classified.get("classificationMeta", {})
                                 .get("militaryClassCounts", {}) or {}).items()},
              "| roles:", classified.get("classificationMeta", {}).get("roleCounts"))
    except Exception as e:
        print("CLASSIFY WARNING:", type(e).__name__, str(e)[:200])

    os.makedirs(a.cases_dir, exist_ok=True)
    stats_path = os.path.join(a.cases_dir, f"{a.case_id}_stats.json")
    with open(stats_path, "w") as fh:
        _json.dump(stats, fh, indent=1)
    print("stats saved:", stats_path)

    if a.stats_only:
        return

    # ---------------- render stack on block grids ----------------
    outdir = os.path.join(a.outdir, a.case_id)
    os.makedirs(outdir, exist_ok=True)
    artifacts = {}

    def reg(name):
        return os.path.join(outdir, name)

    rs.save_gray(F["w_hh0"], reg("hh_t0.png")); artifacts["hh_t0.png"] = "HH gamma0 dB, T0, 200 m blocks, 2-98% contrast"
    rs.save_gray(F["w_hh1"], reg("hh_t1.png")); artifacts["hh_t1.png"] = "HH gamma0 dB, T1, 200 m blocks"
    rs.save_gray(F["w_hv0"], reg("hv_t0.png")); artifacts["hv_t0.png"] = "HV gamma0 dB, T0, 200 m blocks"
    rs.save_gray(F["w_hv1"], reg("hv_t1.png")); artifacts["hv_t1.png"] = "HV gamma0 dB, T1, 200 m blocks"
    rs.save_rgb(F["w_hh0"], F["w_hv0"], F["w_cp0"], reg("composite_t0.png"))
    artifacts["composite_t0.png"] = "R=HH G=HV B=CPR dB, T0, 200 m blocks"
    rs.save_rgb(F["w_hh1"], F["w_hv1"], F["w_cp1"], reg("composite_t1.png"))
    artifacts["composite_t1.png"] = "R=HH G=HV B=CPR dB, T1, 200 m blocks"

    vmax = max(4.0, float(np.nanpercentile(np.abs(F["z_struct_s"]), 99)))
    y_km = (cys - cys[-1]) / 1000.0
    x_km = (cxs - cxs[0]) / 1000.0
    ext = [float(x_km[0]), float(x_km[-1]), float(y_km[-1]), float(y_km[0])]
    fig, ax = plt.subplots(figsize=(10, 8), constrained_layout=True)
    im = ax.imshow(F["z_struct_s"], cmap="RdBu_r", extent=ext, vmin=-vmax, vmax=vmax)
    if clusters:
        ax.scatter([c["x_km"] for c in clusters], [c["y_km"] for c in clusters],
                   s=26, facecolors="none", edgecolors="lime", linewidths=1.2, zorder=5)
        for c in clusters[:12]:
            ax.annotate(str(c["id"]), (c["x_km"], c["y_km"]), fontsize=7, color="lime",
                        xytext=(3, 3), textcoords="offset points")
    ax.set_title(f"REAL ΔZstruct — discrete candidates (lime) · {a.case_id}\n"
                 f"SNR zone, {pp.MIN_CLUSTER_AREA_M2:.0f}–{pp.DISCRETE_MAX_M2:.0f} m², "
                 f"Z>{pp.Z_FLAG} · CRID {stats['crid']} · 200 m blocks", fontsize=10)
    ax.set_xlabel("E-W [km]"); ax.set_ylabel("N-S [km]")
    fig.colorbar(im, ax=ax, shrink=0.8, label="ΔZstruct [std]")
    fig.savefig(reg("dz_map.png"), dpi=110)
    plt.close(fig)
    artifacts["dz_map.png"] = "ΔZstruct findings map, lime candidate markers, 200 m blocks"

    # crop selection (taxonomy v2): military FINDINGS first — ranked by
    # confidencePct then |Zstruct|; falls back to raw Z-struct order only if
    # a case produced no military finding at all.
    mil = [c for c in clusters
           if (c.get("classification") or {}).get("role") == "FINDING"]
    mil.sort(key=lambda c: (-(c["classification"].get("confidencePct") or 0),
                            -abs(c.get("mean_Zstruct_std") or 0)))
    crop_queue = (mil or clusters)[:8]
    print(f"crop queue: {len(mil)} military findings -> crops for "
          f"{[c['id'] for c in crop_queue]}")
    for c in crop_queue:
        row = (c["y_km"] * 1000.0) / block_m + (nb_r - 1)
        col = (c["x_km"] * 1000.0) / block_m
        for tag, (hh, hv, cp) in (("t0", (F["w_hh0"], F["w_hv0"], F["w_cp0"])),
                                  ("t1", (F["w_hh1"], F["w_hv1"], F["w_cp1"]))):
            ch = [rs.crop_at(x, row, col, half=8) for x in (hh, hv, cp)]
            up = [rs.upscale_nearest(np.nan_to_num(rs.norm01(x), nan=0.0), 40) for x in ch]
            rs.save_rgb(up[0], up[1], up[2], reg(f"crop_{c['id']:03d}_{tag}.png"))
    artifacts["crop_*.png"] = "1.6 km BEFORE/AFTER crop per candidate, 200 m block pixels (NEAREST x40)"

    hh_disp = np.nan_to_num(rs.norm01(F["w_hh1"]), nan=0.0)
    Image = rs.Image
    im_h = Image.fromarray((hh_disp * 255).astype(np.uint8)).resize((256, 256), Image.BILINEAR)
    im_h.save(reg("relief_hh_heightmap.png"))
    dzpos = np.clip(F["z_struct_s"], 0, vmax) / vmax
    im_d = Image.fromarray((np.nan_to_num(dzpos, nan=0.0) * 255).astype(np.uint8)).resize((256, 256), Image.BILINEAR)
    im_d.save(reg("relief_dz_heightmap.png"))
    comp = np.dstack([rs.norm01(F["w_hh1"]), rs.norm01(F["w_hv1"]), rs.norm01(F["w_cp1"])])
    im_t = Image.fromarray((np.nan_to_num(comp, nan=0.0) * 255).astype(np.uint8)).resize((512, 512), Image.LANCZOS)
    im_t.save(reg("relief_texture.png"))
    artifacts["relief_hh_heightmap.png"] = "3D height field = normalized HH amplitude T1 (radar relief, NOT a DEM)"
    artifacts["relief_dz_heightmap.png"] = "3D height field = positive ΔZstruct (change relief)"
    artifacts["relief_texture.png"] = "3D texture = HH/HV/CPR composite T1"

    man = {
        "caseId": a.case_id, "zone": a.zone, "region": region,
        "t0": stats["t0"], "t1": stats["t1"], "crid": stats["crid"],
        "revisitDays": stats["revisitDays"], "flaggedCount": stats["flaggedCount"],
        "blockScaleM": block_m,
        "pipeline": stats["pipeline"],
        "integrityGate": "block grids are deterministic transformations of verified H5 pixels; pair math = process_pair sequence on staged grids",
        "artifacts": {},
    }
    import glob as _g
    for name, desc in artifacts.items():
        for path in sorted(_g.glob(reg(name))):
            man["artifacts"][os.path.basename(path)] = {
                "desc": desc, "sha256": rs.sha256(path), "bytes": os.path.getsize(path)}
    with open(reg("manifest.json"), "w") as fh:
        _json.dump(man, fh, indent=1)
    print("renders complete:", outdir, f"({len(man['artifacts'])} artifacts)")


def _meta_of(npz_path: str) -> dict:
    side = npz_path.replace(".npz", "_meta.json")
    if os.path.exists(side):
        return json.load(open(side))
    raise SystemExit(f"missing staging metadata: {side}")


def e0_mata_crid(a) -> str:
    return _meta_of(a.t0)["crid"]


if __name__ == "__main__":
    main()
