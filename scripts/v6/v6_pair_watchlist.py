#!/usr/bin/env python3
"""AEGIS-SAR v6 PHASE 2b — native 10 m staging over the AOI watchlist.

For every AOI box (data/real/v6/aoi_watchlist.json):
  * Sentinel-1 RTC (Planetary Computer, gamma0 VV+VH, 10 m native) — pick a
    temporally spread epoch sequence (T2 < T0 < T1 [+T3]) on one
    platform/orbit-direction group; read the exact AOI window from public
    COGs; regrid every epoch onto the T0 target grid (10 m).
  * Sentinel-2 L2A (Element84, no login) — cloud-free visual + B03/B08/B11
    windows nearest each SAR epoch for optical evidence + NDWI/NDSI masks.
  * ESA WorldCover 2021 10 m classes + Copernicus GLO-30 slope.
Everything is cached under /home/z/my-project/v6cache/ (kept out of the repo
until final artifacts pass the gates). Honest logging, per-source retries.
"""
from __future__ import annotations

import json
import os
import sys
import time
from datetime import datetime

import numpy as np
import requests
from pyproj import Transformer
from rasterio.windows import from_bounds
from shapely.geometry import box, shape

import rasterio

REPO = "/home/z/my-project/aegis-push"
CACHE = "/home/z/my-project/v6cache"
STG = f"{CACHE}/staged"
PC = "https://planetarycomputer.microsoft.com/api/stac/v1/search"
E84 = "https://earth-search.aws.element84.com/v1/search"

S1_WINDOW = "2026-08-01T00:00:00Z/2026-12-24T00:00:00Z"
S2_CLOUD_MAX = 30

os.makedirs(STG, exist_ok=True)
os.makedirs(f"{CACHE}/opt", exist_ok=True)
os.makedirs(f"{CACHE}/masks", exist_ok=True)

LOG = open(f"{CACHE}/staging.log", "w")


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


def pick_epochs(items):
    """Group by (platform, orbit_state); choose the biggest group; return
    temporally spread epochs T2<T0<T1[+T3] as sorted item list."""
    if not items:
        return []
    groups = {}
    for it in items:
        p = it["properties"]
        key = (p.get("platform", "?"), p.get("sat:orbit_state", "?"))
        groups.setdefault(key, []).append(it)
    key, its = max(groups.items(), key=lambda kv: len(kv[1]))
    its.sort(key=lambda it: it["properties"]["datetime"])
    dates = [it["properties"]["datetime"][:10] for it in its]
    log(f"  group {key}: {len(its)} items {dates[0]}..{dates[-1]}")
    # T1 = latest; T0 = latest with gap 24..75 d before T1; T2 = latest before T0
    t1i = len(its) - 1
    t1 = datetime.fromisoformat(its[t1i]["properties"]["datetime"])
    t0i = None
    for j in range(t1i - 1, -1, -1):
        gap = (t1 - datetime.fromisoformat(its[j]["properties"]["datetime"])).days
        if 24 <= gap <= 75:
            t0i = j
            break
    t2i = None
    if t0i:
        t0 = datetime.fromisoformat(its[t0i]["properties"]["datetime"])
        for j in range(t0i - 1, -1, -1):
            gap = (t0 - datetime.fromisoformat(its[j]["properties"]["datetime"])).days
            if 10 <= gap <= 60:
                t2i = j
                break
    idx = [i for i in {t2i, t0i, t1i} if i is not None]
    epochs = [its[i] for i in sorted(idx)]
    log(f"  epochs: {[e['properties']['datetime'][:10] for e in epochs]}")
    return epochs


def read_on_grid(href, target_crs, tx, ty, rows, cols, res=10, bands=1):
    """Read a COG resampled onto the target UTM grid. tx,ty = meshgrid arrays
    of target pixel-center UTM coords (same CRS as target_crs)."""
    with rasterio.open(href) as ds:
        tcrs = ds.crs
        if tcrs is None:
            raise ValueError(f"no CRS on {href}")
        same = (tcrs.to_epsg() is not None and
                tcrs.to_epsg() == (target_crs.to_epsg()
                                   if hasattr(target_crs, "to_epsg") else None))
        if not same:
            tr = Transformer.from_crs(target_crs, tcrs, always_xy=True)
            X, Y = tr.transform(tx, ty)
        else:
            X, Y = tx, ty
        inv = ~ds.transform
        C, Rw = inv * (X, Y)
        c0 = float(np.floor(C.min())) - 2
        c1 = float(np.ceil(C.max())) + 2
        r0 = float(np.floor(Rw.min())) - 2
        r1 = float(np.ceil(Rw.max())) + 2
        c0 = max(0, c0); r0 = max(0, r0)
        c1 = min(ds.width, c1); r1 = min(ds.height, r1)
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
        # local affine of the (possibly resampled) read: meters per OUTPUT px
        scale_x = ds.transform.a * (c1 - c0) / out_w
        scale_y = ds.transform.e * (r1 - r0) / out_h
        local = rasterio.Affine(scale_x, 0, ds.transform.c + c0 * ds.transform.a,
                                0, scale_y, ds.transform.f + r0 * ds.transform.e)
        # target row/col of each read pixel center
        inv = ~local
        CC, RR = inv * (X, Y)
        from scipy.ndimage import map_coordinates
        if bands > 1:
            out = np.stack([map_coordinates(arr[b], np.stack([RR, CC]),
                            order=1, mode="constant", cval=np.nan)
                            for b in range(bands)])
        else:
            out = map_coordinates(arr.astype("float32"), np.stack([RR, CC]),
                                  order=1, mode="constant", cval=np.nan)
        return out


def read_geo(href, lon, lat, res=10, bands=1, order=1):
    """Read a geographic-COG (EPSG:4326) onto given lon/lat meshgrids.
    order=0 (nearest) for categorical rasters like WorldCover; 1 bilinear."""
    with rasterio.open(href) as ds:
        inv = ~ds.transform
        C, Rw = inv * (lon, lat)
        c0 = max(0, float(np.floor(C.min())) - 2)
        c1 = float(np.ceil(C.max())) + 2
        r0 = max(0, float(np.floor(Rw.min())) - 2)
        r1 = float(np.ceil(Rw.max())) + 2
        c1 = min(ds.width, c1); r1 = min(ds.height, r1)
        if c1 <= c0 or r1 <= r0:
            raise ValueError(f"window outside raster {href[-50:]}")
        w = rasterio.windows.Window(c0, r0, c1 - c0, r1 - r0)
        arr = ds.read(bands if bands > 1 else 1, window=w)
        local = rasterio.Affine(ds.transform.a, 0, ds.transform.c + c0 * ds.transform.a,
                                0, ds.transform.e, ds.transform.f + r0 * ds.transform.e)
        inv = ~local
        CC, RR = inv * (lon, lat)
        from scipy.ndimage import map_coordinates
        if bands > 1:
            return np.stack([map_coordinates(arr[b], np.stack([RR, CC]),
                             order=order, mode="nearest") for b in range(bands)])
        return map_coordinates(arr.astype("float32"), np.stack([RR, CC]),
                               order=order, mode="nearest")


def tile1deg(lon, lat):
    lo = int(np.floor(lon)); la = int(np.floor(lat))
    ns = "N" if la >= 0 else "S"
    ew = "E" if lo >= 0 else "W"
    return f"{ns}{abs(la):02d}_00_{ew}{abs(lo):03d}_00"


def glo30_href(lon, lat):
    t = tile1deg(lon, lat)
    return ("https://copernicus-dem-30m.s3.amazonaws.com/"
            f"Copernicus_DSM_COG_10_{t}_DEM/Copernicus_DSM_COG_10_{t}_DEM.tif")


def slope_deg(dem):
    gy, gx = np.gradient(dem, 30.0)
    return np.degrees(np.arctan(np.hypot(gx, gy)))


def main():
    wl = json.load(open(f"{REPO}/data/real/v6/aoi_watchlist.json"))
    if len(sys.argv) > 1:
        only = set(sys.argv[1:])
        wl["aois"] = [a for a in wl["aois"] if a["id"] in only]
        log(f"filtered to {len(wl['aois'])} AOIs: {sorted(only)}")
    import planetary_computer as pc
    for aoi in wl["aois"]:
        name = aoi["id"]
        hw = float(aoi["halfWidthKm"]) * 1000.0
        lon, lat = aoi["center"]
        ab = box(lon - 0.05, lat - 0.05, lon + 0.05, lat + 0.05)
        log(f"\n=== AOI {name} ({lon}, {lat}) hw={hw/1000} km ===")

        # ---- target grid in local UTM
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
        log(f"  grid {cols}x{rows} @10 m epsg:{32600 + zone}")

        # ---- Sentinel-1 RTC epochs
        items = stac_search(PC, {"collections": ["sentinel-1-rtc"],
                                 "bbox": [lon - 0.06, lat - 0.06,
                                          lon + 0.06, lat + 0.06],
                                 "datetime": S1_WINDOW, "limit": 80})
        its = inter(items, ab)
        log(f"  S1 RTC: {len(items)} -> {len(its)} intersect AOI")
        epochs = pick_epochs(its)
        if len(epochs) < 3:
            log("  !! <3 epochs — extending search")
            items = stac_search(PC, {"collections": ["sentinel-1-rtc"],
                                     "bbox": [lon - 0.1, lat - 0.1,
                                              lon + 0.1, lat + 0.1],
                                     "datetime": "2026-06-01T00:00:00Z/2026-12-24T00:00:00Z",
                                     "limit": 120})
            its = inter(items, ab)
            epochs = pick_epochs(its)
        meta_epochs = []
        arrs = {}

        def read_epoch(it, tag):
            """Read one RTC epoch; mask nodata (p<=0 -> NaN); accept only if
            the AOI window has usable coverage (RTC lays out nodata over
            layover/shadow in steep terrain)."""
            p = it["properties"]
            signed = pc.sign(it)
            vv = read_on_grid(signed["assets"]["vv"]["href"], tcrs, TX, TY, rows, cols)
            vh = read_on_grid(signed["assets"]["vh"]["href"], tcrs, TX, TY, rows, cols)
            vv = np.where(vv <= 0, np.nan, vv).astype("float32")
            vh = np.where(vh <= 0, np.nan, vh).astype("float32")
            cov = float(np.isfinite(vv).mean())
            log(f"  {tag} try: {it['id']} cov={cov:.2f} vv med={np.nanmedian(vv):.3f}")
            return (vv, vh), cov, it

        # fallback candidates per tag: walk neighbors on the same orbit group
        idx_of = {id(it): i for i, it in enumerate(its)}
        pos = {tag: idx_of[id(it)] for tag, it in
               zip(("T2", "T0", "T1"), epochs) if id(it) in idx_of}
        plan = {
            "T1": [pos.get("T1")] + [max(0, pos.get("T1", 0) - k) for k in (1, 2)],
            "T0": [pos.get("T0")] + [max(0, (pos.get("T0") or 0) - k) for k in (1, 2, 3)],
            "T2": [pos.get("T2")] + [max(0, (pos.get("T2") or 0) - k) for k in (1, 2)],
        }
        seen = set()
        for tag in ("T1", "T0", "T2"):
            got = False
            tried = set()
            for ix in plan[tag]:
                if ix is None or ix in tried or ix in seen:
                    continue
                tried.add(ix)
                (a, cov, it) = read_epoch(its[ix], tag)
                if cov >= 0.5 and np.isfinite(a[0]).any():
                    arrs[tag] = a
                    meta_epochs.append({
                        "tag": tag, "platform": it["properties"].get("platform"),
                        "orbit": it["properties"].get("sat:orbit_state"),
                        "utc": it["properties"]["datetime"], "itemId": it["id"],
                        "collection": "sentinel-1-rtc", "coverage": round(cov, 3)})
                    seen.add(ix)
                    got = True
                    break
            if not got:
                log(f"  !! {tag}: no usable epoch (coverage < 0.5)")
        if len(arrs) < 3:
            log("  !! still <3 usable epochs — SKIPPING AOI")
            continue

        # ---- Sentinel-2 optical near T0 & T1
        s2 = {}
        for tag in ("T0", "T1"):
            center = datetime.fromisoformat(
                [e for e in meta_epochs if e["tag"] == tag][0]["utc"])
            d0 = (center.replace(microsecond=0)
                  ).strftime("%Y-%m-%dT%H:%M:%SZ")
            t0s = (center - __import__("datetime").timedelta(days=16)).strftime("%Y-%m-%d")
            t1s = (center + __import__("datetime").timedelta(days=16)).strftime("%Y-%m-%d")
            its2 = stac_search(E84, {"collections": ["sentinel-2-c1-l2a"],
                                     "bbox": [lon - 0.05, lat - 0.05,
                                              lon + 0.05, lat + 0.05],
                                     "datetime": f"{t0s}/{t1s}",
                                     "limit": 40})
            its2 = [i for i in inter(its2, ab)
                    if i["properties"].get("eo:cloud_cover", 99) <= 45]
            if not its2:
                # relaxed fallback: nearest item to the epoch date, any cloud
                its_any = stac_search(E84, {"collections": ["sentinel-2-c1-l2a"],
                                            "bbox": [lon - 0.05, lat - 0.05,
                                                     lon + 0.05, lat + 0.05],
                                            "limit": 60})
                its_any = inter(its_any, ab)
                if its_any:
                    its2 = [min(its_any, key=lambda i: abs(
                        (datetime.fromisoformat(i["properties"]["datetime"]) - center).days))]
            if not its2:
                log(f"  S2 {tag}: NO item — recorded absent")
                s2[tag] = None
                continue
            it2 = its2[0]
            vis = read_on_grid(it2["assets"]["visual"]["href"], tcrs,
                               TX, TY, rows, cols, bands=3)
            g = read_on_grid(it2["assets"]["green"]["href"], tcrs, TX, TY, rows, cols)
            n = read_on_grid(it2["assets"]["nir"]["href"], tcrs, TX, TY, rows, cols)
            sw = read_on_grid(it2["assets"]["swir16"]["href"], tcrs, TX, TY, rows, cols)
            s2[tag] = {"itemId": it2["id"],
                       "cloud": it2["properties"].get("eo:cloud_cover"),
                       "utc": it2["properties"]["datetime"],
                       "collection": "sentinel-2-c1-l2a"}
            np.savez_compressed(f"{CACHE}/opt/{name}_{tag.lower()}_opt.npz",
                                visual=vis, green=g, nir=n, swir16=sw)
            # true-color PNG for evidence
            from PIL import Image
            v = np.nan_to_num(vis, nan=0.0)
            v = np.clip(v, 0, 255).astype(np.uint8).transpose(1, 2, 0)
            Image.fromarray(v).save(f"{CACHE}/opt/{name}_{tag.lower()}_visual.png")
            log(f"  S2 {tag}: {it2['id']} cloud={s2[tag]['cloud']}%")

        # ---- masks: WorldCover + GLO-30 slope
        wc = None; slope = None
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
            log(f"  GLO-30 elev {np.nanmin(dem):.0f}-{np.nanmax(dem):.0f} m, "
                f"slope med={np.nanmedian(slope):.1f}deg")
        except Exception as e:
            log(f"  GLO-30 FAIL: {e!r}")

        # ---- save staging bundle
        tag_order = [t for t in ("T2", "T0", "T1") if t in arrs]
        out = {"vv": np.stack([arrs[t][0] for t in tag_order]),
               "vh": np.stack([arrs[t][1] for t in tag_order]),
               "tags": tag_order}
        if "T3" in arrs:
            out["vv3"] = arrs["T3"][0]; out["vh3"] = arrs["T3"][1]
        np.savez_compressed(f"{STG}/{name}_s1.npz", **out)
        np.savez_compressed(f"{CACHE}/masks/{name}_masks.npz",
                            worldcover=wc, slope=slope)
        meta = {"aoi": aoi, "grid": {"rows": rows, "cols": cols, "res": 10.0,
                                     "epsg": 32600 + zone, "x0": float(x0),
                                     "y1": float(y1)},
                "epochs": meta_epochs, "sentinel2": s2,
                "worldcoverUrl": wc_url if wc is not None else None,
                "glo30Tile": tile1deg(lon, lat),
                "sensorNote": ("NISAR branch blocked: no Earthdata credentials in "
                               "environment; per master-prompt fallback clause the "
                               "mission runs on Sentinel-1 RTC 10 m + Sentinel-2 L2A "
                               "10 m + GLO-30, labeled with exact item IDs"),
                "builtUtc": datetime.utcnow().isoformat() + "Z"}
        json.dump(meta, open(f"{STG}/{name}_meta.json", "w"), indent=1)
        log(f"  STAGED {name}: {len(meta_epochs)} S1 epochs, S2 {'both' if all(s2.get(t) for t in ('T0','T1')) else 'partial'}")

    log("\n=== STAGING COMPLETE ===")


if __name__ == "__main__":
    main()
