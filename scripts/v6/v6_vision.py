#!/usr/bin/env python3
"""AEGIS-SAR v6 PHASE 2e — adversarial vision courtroom (Prosecutor vs Skeptic).

Every physics survivor faces two independent GLM vision passes on its REAL
10 m evidence panels:
  PROSECUTOR — must point at the exact visible structure/road/pad that changed.
  SKEPTIC    — actively tries to reject the candidate as speckle, water, snow,
               shadow, layover, agriculture or speckle-noise.
A candidate enters VERIFIED_FINDINGS only if the prosecutor sees the change
AND the skeptic cannot reject it. Verdicts are model judgments on real
pixels — never ground truth — and are recorded verbatim as quotes.
"""
from __future__ import annotations

import glob
import json
import os
import re
import subprocess
import time

CAND = "/home/z/my-project/aegis-push/data/real/v6/candidates"
PUB = "/home/z/my-project/aegis-v5/web/public/data"
OUTD = "/home/z/my-project/aegis-push/data/real/v6/vision"
TMP = f"/tmp/vlm_v6_{os.getpid()}"  # per-PID: parallel per-AOI runs never collide

PROSECUTOR = (
    "You are the PROSECUTOR in a satellite change-detection review. IMAGE 1 = "
    "T0 radar (earlier epoch), IMAGE 2 = T1 radar (later epoch), both 10 m "
    "Sentinel-1 at the same place; IMAGE 3 (if present) = Sentinel-2 optical "
    "context. A deterministic physics pipeline flagged a {area:.0f} m² patch "
    "at this location. Look ONLY at the pixels: is there a visible, "
    "geographically specific change consistent with construction activity "
    "(new hard surface, structure, road, earthworks)? Describe exactly WHAT "
    "changed and WHERE in the frame. First line EXACTLY one token: "
    "PROSECUTOR_VISIBLE or PROSECUTOR_UNCLEAR. Then 1-2 sentences (this "
    "becomes the prosecutor quote)."
)

SKEPTIC = (
    "You are the SKEPTIC red-teaming a satellite change-detection candidate. "
    "IMAGE 1 = T0 radar, IMAGE 2 = T1 radar (10 m Sentinel-1), IMAGE 3 = the "
    "delta-Z double-bounce heatmap of the same window, IMAGE 4 (if present) = "
    "Sentinel-2 optical. Your job is to REJECT this candidate by naming a "
    "SPECIFIC natural mechanism you can actually see or infer from the pixels "
    "and the terrain: radar layover/shadow from a visible ridge, seasonal snow "
    "or snowline shift, tidal/water/moisture state change, salt-flat "
    "evaporation, agricultural field rotation, atmospheric/rain cells, or pure "
    "speckle decorrelation with no coherent structure. A vague 'could be "
    "speckle' is NOT enough — if you cannot name a concrete mechanism with "
    "pixel evidence, the candidate stands. First line EXACTLY one token: "
    "SKEPTIC_REJECTED or SKEPTIC_CANNOT_REJECT. Then 1-2 sentences (this "
    "becomes the skeptic quote)."
)


def ask(prompt: str, images: list[str], tries: int = 4) -> dict:
    out = f"{TMP}/resp.json"
    last_err = ""
    for attempt in range(tries):
        if os.path.exists(out):
            os.remove(out)
        cmd = ["z-ai", "vision", "-p", prompt]
        for im in images:
            cmd += ["-i", im]
        cmd += ["-o", out]
        try:
            subprocess.run(cmd, capture_output=True, text=True, timeout=200)
        except subprocess.TimeoutExpired:
            last_err = "cli timeout"
            time.sleep(6 * (attempt + 1))
            continue
        if os.path.exists(out):
            try:
                resp = json.load(open(out))
                content = resp["choices"][0]["message"]["content"].strip()
                first = content.splitlines()[0].strip().upper().replace(" ", "_")
                m = re.search(r"(PROSECUTOR_VISIBLE|PROSECUTOR_UNCLEAR|"
                              r"SKEPTIC_REJECTED|SKEPTIC_CANNOT_REJECT)", first)
                verdict = m.group(1) if m else "UNPARSED"
                quote = " ".join(content.splitlines()[1:]).strip()
                return {"verdict": verdict, "quote": quote[:400], "model": resp.get("model")}
            except Exception as e:
                last_err = f"parse: {e}"
        else:
            last_err = (last_err)[-200:]
        time.sleep(8 * (attempt + 1))
    return {"verdict": "COURT_ERROR", "quote": last_err[-300:], "model": None}


def main():
    import sys
    os.makedirs(TMP, exist_ok=True)
    os.makedirs(OUTD, exist_ok=True)
    only = set(sys.argv[1:])
    for path in sorted(glob.glob(f"{CAND}/*.json")):
        name = os.path.basename(path)[:-5]
        if only and name not in only:
            continue
        res = json.load(open(path))
        survivors = [c for c in res["candidates"] if not c.get("rejected")]
        # courtroom budget: the strongest 8 per AOI (by zAll) go to trial
        survivors.sort(key=lambda c: -c["zAll"])
        survivors = survivors[:8]
        dest = f"{OUTD}/{name}.json"
        prev = {}
        if os.path.exists(dest):
            try:
                prev = {r["id"]: r for r in json.load(open(dest)).get("results", [])}
            except Exception:
                prev = {}
        results = []
        for c in survivors:
            prior = prev.get(c["id"])
            if prior and prior.get("prosecutor", {}).get("verdict") in (
                    "PROSECUTOR_VISIBLE", "PROSECUTOR_UNCLEAR") and \
               prior.get("skeptic", {}).get("verdict") in (
                    "SKEPTIC_REJECTED", "SKEPTIC_CANNOT_REJECT"):
                results.append(prior)
                print(f"[{name}] f{c['id']:04d} cached -> {prior['verified']}")
                continue
            cid = f"{name}_f{c['id']:04d}"
            pdir = f"{PUB}/panels/{cid}"
            t0 = f"{pdir}/sar_t0.png"
            t1 = f"{pdir}/sar_t1.png"
            dz = f"{pdir}/dz_heat.png"
            imgs = [p for p in (t0, t1, dz) if os.path.exists(p)]
            opt = f"{pdir}/opt_t1.png"
            has_opt = os.path.exists(opt)
            if has_opt:
                imgs.append(opt)
            if len(imgs) < 2:
                results.append({"id": c["id"], "verified": False,
                                "prosecutor": {"verdict": "COURT_ERROR", "quote": "panels missing"},
                                "skeptic": {"verdict": "COURT_ERROR", "quote": "panels missing"}})
                continue
            pr = ask(PROSECUTOR.format(area=c["areaM2"]), imgs)
            sk = ask(SKEPTIC, imgs)
            verified = pr["verdict"] == "PROSECUTOR_VISIBLE" and \
                sk["verdict"] == "SKEPTIC_CANNOT_REJECT"
            results.append({"id": c["id"], "caseId": cid,
                            "prosecutor": pr, "skeptic": sk, "verified": verified,
                            "hadOptical": has_opt})
            print(f"[{name}] f{c['id']:04d} pros={pr['verdict']} "
                  f"skp={sk['verdict']} -> verified={verified}", flush=True)
        out = {"aoi": name, "protocol": "prosecutor must see it; skeptic must fail to reject it",
               "results": results,
               "verifiedCount": sum(1 for r in results if r.get("verified"))}
        json.dump(out, open(dest, "w"), indent=1)
        print(f"== {name}: {out['verifiedCount']}/{len(results)} verified -> {dest}")


if __name__ == "__main__":
    main()
