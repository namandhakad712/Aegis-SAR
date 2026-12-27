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
    "You are the PROSECUTOR in a MULTI-SEASON construction-monitoring review. "
    "This is an 18-month stack at ONE fixed location ({t0_date} anchor -> "
    "{last_date} latest, Sentinel-1 RTC 10 m): IMAGE 1 = radar at the "
    "summer/autumn-2025 ANCHOR (T0), IMAGE 2 = radar at the LATEST pass "
    "({last_date}), IMAGE 3 (if present) = cumulative X-RAY change heatmap "
    "vs the T0 anchor (cyan->amber->crimson = growth), IMAGE 4/5 (if present) "
    "= cloud-median optical mosaics of the anchor and latest windows. A "
    "deterministic pipeline flagged a {area:.0f} m2 patch here and the change "
    "was ABSENT at the early anchor. Look ONLY at the pixels: is there a "
    "visible, geographically specific change consistent with construction "
    "(new hard surface, structure, road, apron, earthworks)? Describe WHAT "
    "changed and WHERE. First line EXACTLY one token: PROSECUTOR_VISIBLE or "
    "PROSECUTOR_UNCLEAR. Then 1-2 sentences (this becomes the quote)."
)

SKEPTIC = (
    "You are the SKEPTIC red-teaming a satellite change-detection candidate "
    "from an 18-MONTH MULTI-SEASON stack ({t0_date} anchor -> {last_date} "
    "latest). IMAGE 1 = radar at the T0 anchor (summer/autumn 2025, snow-free "
    "window), IMAGE 2 = radar at the latest pass, IMAGE 3 = cumulative X-RAY "
    "change heatmap vs the T0 anchor, IMAGE 4/5 = cloud-median optical "
    "mosaics (anchor, latest). Your job is still to REJECT this candidate by "
    "naming a SPECIFIC natural mechanism you can actually SEE in these "
    "pixels: radar layover/shadow from a visible ridge, tidal/water/moisture "
    "state change, salt-flat evaporation, agricultural rotation, river "
    "migration, or speckle decorrelation with no coherent structure. NOTE: "
    "the two radar epochs are ~16 months apart in DIFFERENT seasons chosen "
    "snow-free, and the pipeline already verified the change was ABSENT at "
    "the early anchor — a generic 'seasonal snow' claim is only valid if you "
    "can SEE snow in the included optical mosaics or radar frames themselves. "
    "A vague 'could be speckle' is NOT enough — if you cannot name a concrete "
    "mechanism with "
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
        # courtroom budget: the strongest 12 per AOI (by zAll) go to trial
        survivors.sort(key=lambda c: -c["zAll"])
        survivors = survivors[:12]
        eps_meta = {e["tag"]: e["utc"][:10] for e in res.get("epochs", [])}
        stack_tags = sorted(eps_meta)
        T0_DATE = eps_meta.get("T0", stack_tags[0] if stack_tags else "2025")
        LAST_DATE = eps_meta.get(stack_tags[-1], stack_tags[-1] if stack_tags else "2026")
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
            # v8: full multi-epoch strip — SAR T0 vs latest, X-RAY delta,
            # optical before/after. The court sees the construction unfold.
            chips = {ch["tag"]: ch for ch in c.get("epochChips", [])}
            last = c.get("eventTag") or (list(chips)[-1] if chips else "T1")
            imgs = []
            for key in (chips.get("T0", {}).get("sar"),
                        chips.get(last, {}).get("sar"),
                        chips.get(last, {}).get("xray"),
                        chips.get("T0", {}).get("opt"),
                        chips.get(last, {}).get("opt")):
                if key and os.path.exists(f"{PUB}/{key.replace('data/', '')}"):
                    imgs.append(f"{PUB}/{key.replace('data/', '')}")
            has_opt = any("opt_" in p for p in imgs)
            if len(imgs) < 2:
                results.append({"id": c["id"], "verified": False,
                                "prosecutor": {"verdict": "COURT_ERROR", "quote": "panels missing"},
                                "skeptic": {"verdict": "COURT_ERROR", "quote": "panels missing"}})
                continue
            pr = ask(PROSECUTOR.format(area=c["areaM2"], t0_date=T0_DATE, last_date=LAST_DATE), imgs)
            sk = ask(SKEPTIC.format(t0_date=T0_DATE, last_date=LAST_DATE), imgs)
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
