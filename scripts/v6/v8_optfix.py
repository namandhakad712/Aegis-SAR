#!/usr/bin/env python3
"""v8 optical/mask REPAIR pass — fills gaps left by the staging workers.

For every AOI epoch missing {aoi}_{tag}_opt.npz:
  search S2 L2A +-25d (no cloud prefilter), take up to 3 lowest-cloud scenes,
  SCL-mask (0,1,3,8,9,10), median-composite onto the AOI grid. If still empty
  widen to +-35d. Honest absence is recorded, never faked.
For WorldCover: try Planetary Computer signed COGs first (S3 tile 404s on
some tiles), then the direct S3 URL.
For GLO-30 slope: proven copernicus-dem-30m bucket.
Run as 4 parallel workers with AOI args (like the stager).
"""
from __future__ import annotations

import json
import time
import sys
from datetime import datetime, timedelta

import numpy as np
import planetary_computer as pc
import requests
from pyproj import Transformer
from shapely.geometry import box, shape

import rasterio

CACHE = "/home/z/my-project/v6cache"
STG = f"{CACHE}/staged"
OPT = f"{CACHE}/opt"
MASKS = f"{CACHE}/masks"
PC = "https://planetarycomputer.microsoft.com/api/stac/v1/search"
E84 = "https://earth-search.aws.element84.com/v1/search"
PX = 10.0
SCL_MASK = {0, 1, 3, 8, 9, 10}
TAGN = sys.argv[1] if len(sys.argv) > 1 else "R1"
LOG = open(f"{CACHE}/optfix_v8_{TAGN}.log", "w")


def log(*a):
    msg = " ".join(str(x) for x in a)
    print(msg, flush=True)
    LOG.write(msg + "\n")
    LOG.flush()


def stac(url, body, tries=3):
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
            raise ValueError("window outside raster")
        w = rasterio.windows.Window(c0, r0, c1 - c0, r1 - r0)
        out_h = int(round((r1 - r0) * ds.res[0] / res))
        out_w = int(round((c1 - c0) * ds.res[1] / res))
        if out_h < 1 or out_w < 1:
            raise ValueError("degenerate out shape")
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


def read_geo(href, lon, lat, order=1):
    with rasterio.open(href) as ds:
        inv = ~ds.transform
        C, Rw = inv * (lon, lat)
        c0 = max(0, float(np.floor(C.min())) - 2)
        c1 = min(ds.width, float(np.ceil(C.max())) + 2)
        r0 = max(0, float(np.floor(Rw.min())) - 2)
        r1 = min(ds.height, float(np.ceil(Rw.max())) + 2)
        if c1 <= c0 or r1 <= r0:
            raise ValueError("window outside raster")
        w = rasterio.windows.Window(c0, r0, c1 - c0, r1 - r0)
        out_h = int(round((r1 - r0) * abs(ds.transform.e) / PX))
        out_w = int(round((c1 - c0) * abs(ds.transform.a) / PX))
        if out_h < 1 or out_w < 1:
            raise ValueError("degenerate out shape")
        rs = rasterio.enums.Resampling.nearest if order == 0 else rasterio.enums.Resampling.bilinear
        return ds.read(1, window=w, out_shape=(out_h, out_w), resampling=rs).astype("float32")


def main():
    wl = json.load(open("/home/z/my-project/aegis-push/data/real/v6/aoi_watchlist.json"))
    only = set(sys.argv[1:])
    aois = [a for a in wl["aois"] if a["id"] in only] if only else wl["aois"]
    from PIL import Image
    for aoi in aois:
        name = aoi["id"]
        meta = json.load(open(f"{STG}/{name}_meta.json"))
        rows, cols = meta["grid"]["rows"], meta["grid"]["cols"]
        epsg = meta["grid"]["epsg"]
        x0, y1 = meta["grid"]["x0"], meta["grid"]["y1"]
        lon, lat = aoi["center"]
        ab = box(lon - 0.06, lat - 0.06, lon + 0.06, lat + 0.06)
        zone = int((lon + 180) // 6) + 1
        tcrs = rasterio.crs.CRS.from_epsg(32600 + zone)
        tr = Transformer.from_crs("EPSG:4326", tcrs, always_xy=True)
        cx, cy = tr.transform(lon, lat)
        gx = x0 + np.arange(cols) * PX
        gy = y1 - np.arange(rows) * PX
        TX, TY = np.meshgrid(gx, gy)
        inv_tr = Transformer.from_crs(tcrs, "EPSG:4326", always_xy=True)
        LON, LAT = inv_tr.transform(TX, TY)

        # ---- per-epoch S2 median composites ----
        for ep in meta["epochs"]:
            tag = ep["tag"]
            dst = f"{OPT}/{name}_{tag.lower()}_opt.npz"
            if __import__("os").path.exists(dst):
                continue
            center = datetime.fromisoformat(ep["utc"])
            got = False
            for win in (25, 35):
                d0 = (center - timedelta(days=win)).strftime("%Y-%m-%dT00:00:00Z")
                d1 = (center + timedelta(days=win)).strftime("%Y-%m-%dT23:59:59Z")
                its2 = stac(E84, {"collections": ["sentinel-2-c1-l2a"],
                                  "bbox": [lon - 0.05, lat - 0.05, lon + 0.05, lat + 0.05],
                                  "datetime": f"{d0}/{d1}", "limit": 80})
                its2 = sorted(inter(its2, ab), key=lambda i: i["properties"].get("eo:cloud_cover", 99))
                stack, used, best = [], [], None
                for it2 in its2[:3]:
                    try:
                        vis = read_on_grid(it2["assets"]["visual"]["href"], tcrs, TX, TY, rows, cols, bands=3)
                        scl = read_on_grid(it2["assets"]["scl"]["href"], tcrs, TX, TY, rows, cols)
                        good = ~np.isin(scl.astype("int16"), list(SCL_MASK))
                        vis = np.where(good[None, :, :], vis, np.nan)
                        if np.isfinite(vis).any():
                            stack.append(vis)
                            used.append(it2["id"])
                            if best is None:
                                best = it2
                    except Exception as e:
                        log(f"  {name} {tag} scene fail {e!r}")
                if stack:
                    med = np.nanmedian(np.stack(stack), axis=0)
                    g = read_on_grid(best["assets"]["green"]["href"], tcrs, TX, TY, rows, cols)
                    n = read_on_grid(best["assets"]["nir"]["href"], tcrs, TX, TY, rows, cols)
                    sw = read_on_grid(best["assets"]["swir16"]["href"], tcrs, TX, TY, rows, cols)
                    np.savez_compressed(dst, visual=med, green=g, nir=n, swir16=sw)
                    v = np.nan_to_num(med, nan=0.0)
                    v = np.clip(v, 0, 255).astype(np.uint8).transpose(1, 2, 0)
                    Image.fromarray(v).save(f"{OPT}/{name}_{tag.lower()}_visual.png")
                    log(f"  {name} {tag}: median of {len(stack)} scenes win={win}d best-cloud={best['properties'].get('eo:cloud_cover')}%")
                    got = True
                    break
            if not got:
                log(f"  {name} {tag}: S2 composite ABSENT even at +-{win}d (honest)")

        # ---- WorldCover (PC first, S3 fallback) ----
        mp = f"{MASKS}/{name}_masks.npz"
        d = dict(np.load(mp, allow_pickle=True))
        wc = d.get("worldcover")
        if not isinstance(wc, np.ndarray) or wc.size != rows * cols:
            wc = None
            for src in ("pc", "s3"):
                try:
                    if src == "pc":
                        items = stac(PC, {"collections": ["esa-worldcover"],
                                          "bbox": [lon - 0.02, lat - 0.02, lon + 0.02, lat + 0.02], "limit": 5})
                        if not items:
                            raise ValueError("no PC worldcover item")
                        href = pc.sign(items[0])["assets"]["map"]["href"]
                        wc = read_geo(href, LON, LAT, order=0).astype("int16")
                    else:
                        la = int(np.floor(lat)); lo = int(np.floor(lon))
                        url = ("https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/"
                               f"ESA_WorldCover_10m_2021_v200_{'N' if la>=0 else 'S'}{abs(la)//3*3:02d}"
                               f"{'E' if lo>=0 else 'W'}{abs(lo)//3*3:03d}_Map.tif")
                        wc = read_geo(url, LON, LAT, order=0).astype("int16")
                    if wc.shape != (rows, cols):
                        raise ValueError(f"wc shape {wc.shape}")
                    log(f"  {name}: WorldCover OK via {src} classes={sorted(np.unique(wc).tolist())[:8]}")
                    break
                except Exception as e:
                    log(f"  {name}: WorldCover via {src} FAIL {e!r}")
            if wc is None:
                wc = np.full((rows, cols), np.nan, dtype="float32")
                log(f"  {name}: WorldCover ABSENT -> NaN (G1 relies on NDWI/NDSI)")
            d["worldcover"] = wc
            np.savez_compressed(mp, **d)

        # ---- GLO-30 slope ----
        d = dict(np.load(mp, allow_pickle=True))
        slope = d.get("slope")
        if not isinstance(slope, np.ndarray) or slope.size != rows * cols:
            try:
                la = int(np.floor(lat)); lo = int(np.floor(lon))
                t = (f"{'N' if la >= 0 else 'S'}{abs(la):02d}_00_"
                     f"{'E' if lo >= 0 else 'W'}{abs(lo):03d}_00")
                url = ("https://copernicus-dem-30m.s3.amazonaws.com/"
                       f"Copernicus_DSM_COG_10_{t}_DEM/Copernicus_DSM_COG_10_{t}_DEM.tif")
                dem = read_geo(url, LON, LAT)
                gy2, gx2 = np.gradient(dem, 30.0)
                slope = np.degrees(np.arctan(np.hypot(gx2, gy2))).astype("float32")
                if slope.shape != (rows, cols):
                    from scipy.ndimage import zoom
                    slope = np.asarray(zoom(slope, (rows / slope.shape[0], cols / slope.shape[1]), order=1), dtype="float32")[:rows, :cols]
                log(f"  {name}: GLO-30 slope OK med={np.nanmedian(slope):.1f}deg")
            except Exception as e:
                slope = np.full((rows, cols), np.nan, dtype="float32")
                log(f"  {name}: GLO-30 FAIL {e!r} -> NaN")
            d["slope"] = slope
            np.savez_compressed(mp, **d)
    log(f"=== OPTFIX {TAGN} COMPLETE ===")


if __name__ == "__main__":
    main()
