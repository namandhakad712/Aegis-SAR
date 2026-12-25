#!/usr/bin/env python3
"""Re-fetch nyoma_alg Sentinel-2 T1 optical with a min-cloud Nov15-Dec24 search
(the staging fallback had accepted a 71%-cloud item; winter Ladakh needs a
clean optical for the courtroom + NDSI firewall)."""
import json

import numpy as np
import rasterio
import requests
from PIL import Image
from pyproj import Transformer
from rasterio.warp import transform_bounds
from rasterio.windows import from_bounds

name, lon, lat = "nyoma_alg", 78.6497, 33.2055

r = requests.post("https://earth-search.aws.element84.com/v1/search",
                  json={"collections": ["sentinel-2-c1-l2a"],
                        "bbox": [lon - 0.05, lat - 0.05, lon + 0.05, lat + 0.05],
                        "datetime": "2026-11-15T00:00:00Z/2026-12-24T00:00:00Z",
                        "query": {"eo:cloud_cover": {"lt": 30}}, "limit": 20}, timeout=60)
its = sorted(r.json().get("features", []),
             key=lambda i: i["properties"].get("eo:cloud_cover", 99))
it = its[0]
print("nyoma new optical:", it["id"], it["properties"].get("eo:cloud_cover"), "% cloud")

meta = json.load(open(f"/home/z/my-project/v6cache/staged/{name}_meta.json"))
epsg = meta["grid"]["epsg"]
x0, y1 = meta["grid"]["x0"], meta["grid"]["y1"]
rows, cols = meta["grid"]["rows"], meta["grid"]["cols"]
tr = Transformer.from_crs(f"EPSG:{epsg}", "EPSG:4326", always_xy=True)
lonN, latN = tr.transform(x0, y1)
lonF, latF = tr.transform(x0 + cols * 10, y1 - rows * 10)
bb = (min(lonN, lonF), min(latN, latF), max(lonN, lonF), max(latN, latF))


def read_asset(key, bands):
    with rasterio.open(it["assets"][key]["href"]) as ds:
        b = transform_bounds("EPSG:4326", ds.crs, *bb)
        w = from_bounds(*b, transform=ds.transform)
        if bands > 1:
            return ds.read(window=w, out_shape=(bands, rows, cols))
        return ds.read(1, window=w, out_shape=(rows, cols))


vis = read_asset("visual", 3)
g = read_asset("green", 1)
n = read_asset("nir", 1)
sw = read_asset("swir16", 1)
np.savez_compressed(f"/home/z/my-project/v6cache/opt/{name}_t1_opt.npz",
                    visual=vis, green=g, nir=n, swir16=sw)
v = np.clip(np.nan_to_num(vis, nan=0), 0, 255).astype(np.uint8).transpose(1, 2, 0)
Image.fromarray(v).save(f"/home/z/my-project/v6cache/opt/{name}_t1_visual.png")
meta["sentinel2"]["t1"] = {"itemId": it["id"],
                           "cloud": it["properties"].get("eo:cloud_cover"),
                           "utc": it["properties"]["datetime"],
                           "collection": "sentinel-2-c1-l2a",
                           "note": "re-fetched 2026-12-25: min-cloud item in Nov15-Dec24 window (was 71% cloud)"}
json.dump(meta, open(f"/home/z/my-project/v6cache/staged/{name}_meta.json", "w"), indent=1)
print("nyoma optical replaced")
