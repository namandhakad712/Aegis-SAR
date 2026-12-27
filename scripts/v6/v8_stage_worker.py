#!/usr/bin/env python3
"""AEGIS-SAR v8 PHASE 2b — multi-season 6-epoch staging (snow-trap defeat).

Per AOI (positional filter args = worker partition):
  * Sentinel-1 RTC 6-epoch chronological stack T0..T5 spanning mid-2025 ->
    Dec 2026 on ONE (platform, orbit) group:
      T0 summer-2025  T1 autumn-2025  T2 spring-2026  T3 summer-2026
      T4 autumn-2026  T5 latest-2026
    Snow-free anchors make construction visible; winter pairs are gone.
  * Sentinel-2 L2A per epoch: 30-day cloud-masked RGB MEDIAN composite
    (SCL-masked median across up to 3 scenes) + NDWI/NDSI bands from the
    single lowest-cloud scene. No more single-scene black boxes.
  * ESA WorldCover 2021 + Copernicus GLO-30 slope (unchanged).

Usage: python3 v8_stage_worker.py <AOI_ID_1> <AOI_ID_2> ...
"""
from __future__ import annotations

import json
import os
import sys
import time
from datetime import datetime, timedelta

import numpy as np
import requests
import planetary_computer as pc
from pyproj import Transformer
from shapely.geometry import box, shape

import rasterio

REPO = "/home/z/my-project/aegis-push"
CACHE = "/home/z/my-project/v6cache"
STG = f"{CACHE}/staged"
OPT = f"{CACHE}/opt"
PC = "https://planetarycomputer.microsoft.com/api/stac/v1/search"
E84 = "https://earth-search.aws.element84.com/v1/search"

# T0..T5 seasonal anchor windows (chronological, snow-free biased except latest)
SEASONS = [
    ("T0", "2025-06-01T00:00:00Z", "2025-08-31T23:59:59Z"),
    ("T1", "2025-09-01T00:00:00Z", "2025-11-30T23:59:59Z"),
    ("T2", "2026-03-01T00:00:00Z", "2026-05-31T23:59:59Z"),
    ("T3", "2026-06-01T00:00:00Z", "2026-08-31T23:59:59Z"),
    ("T4", "2026-09-01T00:00:00Z", "2026-11-30T23:59:59Z"),
    ("T5", "2026-11-15T00:00:00Z", "2026-12-27T00:00:00Z"),
]
S2_CLOUD_MAX = 60  # per-scene cap; median + SCL masking cleans the rest
SCL_MASK = {0, 1, 3, 8, 9, 10}  # nodata, saturated, clouds, cirrus

os.makedirs(STG, exist_ok=True)
os.makedirs(OPT, exist_ok=True)
os.makedirs(f"{CACHE}/masks", exist_ok=True)

TAG = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith(("n", "s", "z", "c", "d", "g", "m", "v", "w", "t")) else "W"
LOGP = f"{CACHE}/staging_v8_{TAG}.log"
LOG = open(LOGP, "w")


def log(*a):
    msg = " ".join(str(x) for x in a)
    print(msg, flush=True)
    LOG.write(msg + "\n")
    LOG.flush()


def stac_search(url, body, tries=3):
    for i in range(tries):
        try:
            r = requests.post(url, json=body, timeout=60)
            if r.ok:
                return r.json().get("features", [])
        except Exception as e:
            log(f"  stac try {i}: {e!r}")
        time.sleep(4)
    return []


def inter(items, ab):
    out = []
    for it in items:
        try:
            if shape(it["geometry"]).intersects(ab):
                out.append(it)
        except Exception:
            pass
    return out


# ---- grid readers (ported from v6 stager) ---------------------------------
def read_on_grid(href, target_crs, tx, ty, rows, cols, res=10, bands=1):
    with rasterio.open(href) as ds:
        tcrs = ds.crs
        same = (tcrs is not None and tcrs.to_epsg() is not None
                and tcrs.to_epsg() == (target_crs.to_epsg() if hasattr(target_crs, "to_epsg") else None))
        if not same:
            tr = Transformer.from_crs(target_crs, tcrs, always_xy=True)
            X, Y = tr.transform(tx, ty)
        else:
            X, Y = tx, ty
        inv = ~ds.transform
        C, Rw = inv * (X, Y)
        c0 = max(0, float(np.floor(C.min())) - 2)
        c1 = min(ds.width, float(np.ceil(C.max())) + 2)
        r0 = max(0, float(np.floor(Rw.min())) - 2)
        r1 = min(ds.height, float(np.ceil(Rw.max())) + 2)
        if c1 <= c0 or r1 <= r0:
            raise ValueError(f"window outside raster {href[-50:]}")
        w = rasterio.windows.Window(c0, r0, c1 - c0, r1 - r0)
        out_h = int(round((r1 - r0) * ds.res[0] / res))
        out_w = int(round((c1 - c0) * ds.res[1] / res))
        rs = (rasterio.enums.Resampling.bilinear if res < ds.res[0]
              else rasterio.enums.Resampling.nearest)
        if bands > 1:
            arr = ds.read(window=w, out_shape=(bands, out_h, out_w), resampling=rs)
        else:
            arr = ds.read(1, window=w, out_shape=(out_h, out_w), resampling=rs)
        scale_x = ds.transform.a * (c1 - c0) / out_w
        scale_y = ds.transform.e * (r1 - r0) / out_h
        local = rasterio.Affine(scale_x, 0, ds.transform.c + c0 * ds.transform.a,
                                0, scale_y, ds.transform.f + r0 * ds.transform.e)
        inv = ~local
        CC, RR = inv * (X, Y)
        from scipy.ndimage import map_coordinates
        if bands > 1:
            return np.stack([map_coordinates(arr[b], np.stack([RR, CC]), order=1,
                            mode="constant", cval=np.nan) for b in range(bands)])
        return map_coordinates(arr.astype("float32"), np.stack([RR, CC]), order=1,
                               mode="constant", cval=np.nan)


def read_geo(href, lon, lat, res=10, bands=1, order=1):
    with rasterio.open(href) as ds:
        inv = ~ds.transform
        C, Rw = inv * (lon, lat)
        c0 = max(0, float(np.floor(C.min())) - 2)
        c1 = min(ds.width, float(np.ceil(C.max())) + 2)
        r0 = max(0, float(np.floor(Rw.min())) - 2)
        r1 = min(ds.height, float(np.ceil(Rw.max())) + 2)
        if c1 <= c0 or r1 <= r0:
            raise ValueError(f"window outside raster {href[-50:]}")
        w = rasterio.windows.Window(c0, r0, c1 - c0, r1 - r0)
        out_h = int(round((r1 - r0) * abs(ds.transform.e) / res))
        out_w = int(round((c1 - c0) * abs(ds.transform.a) / res))
        rs = rasterio.enums.Resampling.nearest if order == 0 else rasterio.enums.Resampling.bilinear
        if bands > 1:
            arr = ds.read(window=w, out_shape=(bands, out_h, out_w), resampling=rs)
        else:
            arr = ds.read(1, window=w, out_shape=(out_h, out_w), resampling=rs)
        return arr.astype("float32")


def slope_deg(dem):
    gy, gx = np.gradient(dem, 30.0)
    return np.degrees(np.arctan(np.hypot(gx, gy)))


def tile1deg(lon, lat):
    return f"{'N' if lat >= 0 else 'S'}{abs(int(lat)):02d}_{'E' if lon >= 0 else 'W'}{abs(int(lon)):03d}"


def glo30_href(lon, lat):
    la, lo = tile1deg(lon, lat).split("_")
    return ("https://copernicus-demo-data.s3.amazonaws.com/"
            f"Copernicus_DSM_COG_10_{la}_00_{lo}_00_DEM/"
            f"Copernicus_DSM_COG_10_{la}_00_{lo}_00_DEM.tif")


def main():
    wl = json.load(open(f"{REPO}/data/real/v6/aoi_watchlist.json"))
    only = set(sys.argv[1:])
    aois = [a for a in wl["aois"] if a["id"] in only] if only else wl["aois"]
    log(f"=== v8 worker over {len(aois)} AOIs: {sorted(a['id'] for a in aois)} ===")
    for aoi in aois:
        name = aoi["id"]
        hw = float(aoi["halfWidthKm"]) * 1000.0
        lon, lat = aoi["center"]
        ab = box(lon - 0.05, lat - 0.05, lon + 0.05, lat + 0.05)
        log(f"\n=== AOI {name} ({lon}, {lat}) hw={hw/1000} km ===")
        zone = int((lon + 180) // 6) + 1
        tcrs = rasterio.crs.CRS.from_epsg(32600 + zone)
        tr = Transformer.from_crs("EPSG:4326", tcrs, always_xy=True)
        cx, cy = tr.transform(lon, lat)
        cols = int(round((2 * hw) / 10.0))
        rows = cols
        x0 = np.floor((cx - hw) / 10.0) * 10.0 + 5.0
        y1 = np.ceil((cy + hw) / 10.0) * 10.0 - 5.0
        gx = x0 + np.arange(cols) * 10.0
        gy = y1 - np.arange(rows) * 10.0
        TX, TY = np.meshgrid(gx, gy)
        inv_tr = Transformer.from_crs(tcrs, "EPSG:4326", always_xy=True)
        LON, LAT = inv_tr.transform(TX, TY)

        def read_epoch(it):
            signed = pc.sign(it)
            vv = read_on_grid(signed["assets"]["vv"]["href"], tcrs, TX, TY, rows, cols)
            vh = read_on_grid(signed["assets"]["vh"]["href"], tcrs, TX, TY, rows, cols)
            vv = np.where(vv <= 0, np.nan, vv).astype("float32")
            vh = np.where(vh <= 0, np.nan, vh).astype("float32")
            cov = float(np.isfinite(vv).mean())
            return (vv, vh), cov

        def okey(it):
            p = it["properties"]
            return (p.get("platform", "?"), p.get("sat:orbit_state", "?"))

        # ---- Sentinel-1: per-season searches (orbit-consistent with T0) ----
        meta_epochs, arrs = [], {}
        pref = None
        for tag, w0, w1 in SEASONS:
            its = stac_search(PC, {"collections": ["sentinel-1-rtc"],
                                   "bbox": [lon - 0.06, lat - 0.06,
                                            lon + 0.06, lat + 0.06],
                                   "datetime": f"{w0}/{w1}", "limit": 60})
            its = inter(its, ab)
            if pref and tag != "T0":
                same = [it for it in its if okey(it) == pref]
                if same:
                    its = same
            its.sort(key=lambda it: it["properties"]["datetime"])
            if not its:
                log(f"  !! {tag}: no scene in window {w0[:10]}..{w1[:10]}")
                continue
            got = False
            for it in reversed(its):  # latest in window first
                (a, cov) = read_epoch(it)
                log(f"  {tag} try: {it['id']} {it['properties']['datetime'][:10]} cov={cov:.2f}")
                if cov >= 0.5 and np.isfinite(a[0]).any():
                    arrs[tag] = a
                    meta_epochs.append({
                        "tag": tag, "platform": it["properties"].get("platform"),
                        "orbit": it["properties"].get("sat:orbit_state"),
                        "utc": it["properties"]["datetime"], "itemId": it["id"],
                        "collection": "sentinel-1-rtc", "coverage": round(cov, 3)})
                    if pref is None:
                        pref = okey(it)
                        log(f"  orbit preference locked: {pref}")
                    got = True
                    break
            if not got:
                log(f"  !! {tag}: no usable epoch (coverage < 0.5)")
        if len(arrs) < 4:
            log(f"  !! only {len(arrs)} usable epochs (<4) — SKIPPING AOI")
            continue
        tag_order = [t for t, _, _ in SEASONS if t in arrs]

        # ---- Sentinel-2 per epoch: cloud-masked RGB median composite ----
        from PIL import Image
        s2 = {}
        for tag in tag_order:
            center = datetime.fromisoformat(
                [e for e in meta_epochs if e["tag"] == tag][0]["utc"])
            d0 = (center - timedelta(days=20)).strftime("%Y-%m-%dT00:00:00Z")
            d1 = (center + timedelta(days=20)).strftime("%Y-%m-%dT23:59:59Z")
            its2 = stac_search(E84, {"collections": ["sentinel-2-c1-l2a"],
                                     "bbox": [lon - 0.05, lat - 0.05,
                                              lon + 0.05, lat + 0.05],
                                     "datetime": f"{d0}/{d1}", "limit": 60})
            its2 = [i for i in inter(its2, ab)
                    if i["properties"].get("eo:cloud_cover", 99) <= S2_CLOUD_MAX]
            its2.sort(key=lambda i: i["properties"].get("eo:cloud_cover", 99))
            if not its2:
                log(f"  S2 {tag}: NO scene in +-20d — epoch optical absent (honest)")
                s2[tag] = None
                continue
            stack, used = [], []
            for it2 in its2[:3]:
                try:
                    signed = pc.sign(it2) if "planetarycomputer" in str(it2["links"]) else it2
                    vis = read_on_grid(it2["assets"]["visual"]["href"], tcrs,
                                       TX, TY, rows, cols, bands=3)
                    scl = read_on_grid(it2["assets"]["scl"]["href"], tcrs,
                                       TX, TY, rows, cols)
                    good = ~np.isin(scl.astype("int16"), list(SCL_MASK))
                    vis = np.where(good[None, :, :], vis, np.nan)
                    if np.isfinite(vis).any():
                        stack.append(vis)
                        used.append({"id": it2["id"],
                                     "cloud": it2["properties"].get("eo:cloud_cover")})
                except Exception as e:
                    log(f"  S2 {tag} scene fail: {e!r}")
            if not stack:
                s2[tag] = None
                continue
            med = np.nanmedian(np.stack(stack), axis=0)
            best = its2[0]
            g = read_on_grid(best["assets"]["green"]["href"], tcrs, TX, TY, rows, cols)
            n = read_on_grid(best["assets"]["nir"]["href"], tcrs, TX, TY, rows, cols)
            sw = read_on_grid(best["assets"]["swir16"]["href"], tcrs, TX, TY, rows, cols)
            s2[tag] = {"itemId": best["id"], "cloud": best["properties"].get("eo:cloud_cover"),
                       "utc": best["properties"]["datetime"], "scenes": used,
                       "collection": "sentinel-2-c1-l2a"}
            np.savez_compressed(f"{OPT}/{name}_{tag.lower()}_opt.npz",
                                visual=med, green=g, nir=n, swir16=sw)
            v = np.nan_to_num(med, nan=0.0)
            v = np.clip(v, 0, 255).astype(np.uint8).transpose(1, 2, 0)
            Image.fromarray(v).save(f"{OPT}/{name}_{tag.lower()}_visual.png")
            log(f"  S2 {tag}: median of {len(stack)} scenes, best {best['id']} cloud={s2[tag]['cloud']}%")

        # ---- masks (WorldCover + GLO-30) ----
        wc = None
        slope = None
        wc_url = None
        try:
            la = int(np.floor(lat)); lo = int(np.floor(lon))
            wc_url = ("https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/"
                      f"ESA_WorldCover_10m_2021_v200_{'N' if la>=0 else 'S'}{abs(la)//3*3:02d}"
                      f"{'E' if lo>=0 else 'W'}{abs(lo)//3*3:03d}_Map.tif")
            wc = read_geo(wc_url, LON, LAT, order=0).astype("int16")
            log(f"  WorldCover classes={sorted(np.unique(wc).tolist())}")
        except Exception as e:
            log(f"  WorldCover FAIL: {e!r}")
        try:
            dem = read_geo(glo30_href(lon, lat), LON, LAT)
            slope = slope_deg(dem)
            log(f"  GLO-30 elev {np.nanmin(dem):.0f}-{np.nanmax(dem):.0f} m")
        except Exception as e:
            log(f"  GLO-30 FAIL: {e!r}")

        np.savez_compressed(f"{STG}/{name}_s1.npz",
                            vv=np.stack([arrs[t][0] for t in tag_order]),
                            vh=np.stack([arrs[t][1] for t in tag_order]),
                            tags=tag_order)
        np.savez_compressed(f"{CACHE}/masks/{name}_masks.npz", worldcover=wc, slope=slope)
        meta = {"aoi": aoi, "grid": {"rows": rows, "cols": cols, "res": 10.0,
                                     "epsg": 32600 + zone, "x0": float(x0), "y1": float(y1)},
                "epochs": meta_epochs, "sentinel2": s2,
                "worldcoverUrl": wc_url,
                "glo30Tile": tile1deg(lon, lat),
                "sensorNote": ("NISAR blocked (no Earthdata creds); v8 = Sentinel-1 RTC "
                               "6-epoch multi-season stack + Sentinel-2 L2A cloud-masked "
                               "median composites + GLO-30 + WorldCover"),
                "builtUtc": datetime.utcnow().isoformat() + "Z"}
        json.dump(meta, open(f"{STG}/{name}_meta.json", "w"), indent=1)
        log(f"  STAGED {name}: {len(tag_order)} epochs {tag_order}, "
            f"S2 epochs={sum(1 for t in tag_order if s2.get(t))}")
    log(f"\n=== WORKER {TAG} COMPLETE ===")


if __name__ == "__main__":
    main()
