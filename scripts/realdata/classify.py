#!/usr/bin/env python3
"""AEGIS-SAR deterministic classification layer (Gate-7: metric -> class + confidence + ranked hypotheses).

TAXONOMY v2 — MILITARY-4 DOCTRINE (operator directive): the platform reports
MILITARY-ACTIVITY findings only. `classification.primary` is ALWAYS one of

    NEW_HARD_SCATTERER · STRUCTURE_OR_FOUNDATION
    SURFACE_DISTURBANCE_EXCAVATION · TRACK_OR_BERM_FORMATION

or INSUFFICIENT_EVIDENCE. Water / vegetation / riverine / regime signatures
are demoted to `classification.context` and can never become a primary
finding. Every candidate additionally carries `classification.role`:

    FINDING       military class passed its gate, outranks every gated
                  context class (ties demote — zero-false-positive), cleared
                  the 0.35 depth floor and the weak-magnitude gate
    CONTEXT       a non-military interpretation dominates the signature
    INSUFFICIENT  evidence too weak / ambiguous for any military call

Turns REAL NISAR L-band GCOV candidate metrics (per-candidate dHH / dCPR /
Z-struct / area / geometry from process_pair.py, plus optional geoAudit and
epochPresence) into:

  * classification.primary        - military class or INSUFFICIENT_EVIDENCE
  * classification.role           - FINDING / CONTEXT / INSUFFICIENT
  * classification.context        - demoted non-military interpretation
  * classification.confidence     - LOW / MODERATE / HIGH + confidencePct (0-100)
  * classification.hypotheses     - 2-4 ranked interpretations with explicit,
                                    numeric reasoning from the candidate's OWN numbers

ZERO-FABRICATION CONTRACT (LEARNINGS #35, #31):
  * No ground truth is ever claimed. Every class is a ranked interpretation.
  * Every threshold below is derived from the REAL seg-009 candidate
    distribution (n=454, data/real/out/real_seg009_stats.json) and carries a
    comment citing the percentile it came from. Nothing is from memory.
  * The classifier NEVER uses lat/lon to guess a country or a region. It reads
    Gate-6 geoAudit verdicts only, and scores geo as "absent evidence" when
    the artifact carries no geoAudit. lat/lon are passed through untouched.
  * INSUFFICIENT_EVIDENCE is a valid, encouraged outcome.
  * Deterministic: pure functions of the input artifact, no randomness.

UNITS NOTE (metric gap, kept honest): the stats fields mean_dHH_dB and
mean_dCPR_dB carry MAD-standardized Z units, not dB — process_pair.py computes
them as dz_hh = z_hh1 - z_hh0 / dz_cp = z_cp1 - z_cp0 where the z_* fields are
MAD Z-scores (see LEARNINGS #15 real-look adaptation). This classifier works
in those native MAD-Z units and labels them "MAD-Z" in every reasoning string.
The "_dB" suffix is a legacy mislabel in the schema (reported, not silently
re-labelled here because other files must not be modified).

Usage:
  python3 classify.py --stats data/real/out/real_seg009_stats.json \
                      [--out data/real/out/real_seg009_stats.classified.json] \
                      [--summary] [--selfcheck]

Importable:
  from classify import classify_stats, classify_file, THRESHOLDS, EVIDENCE_FACTORS
"""
from __future__ import annotations

import argparse
import json
import os
import re

CLASSIFIER_VERSION = "2.0.0"
THRESHOLDS_SOURCE = ("seg-009 REAL distribution: 454 discrete candidates in "
                     "data/real/out/real_seg009_stats.json (NISAR L-band GCOV, "
                     "033->035, 24 d revisit); percentiles computed from the "
                     "artifact's own metrics, never from memory")

# ---------------------------------------------------------------------------
# THRESHOLDS — every value cites its seg-009 empirical percentile (n=454).
# Units: MAD-Z for dHH / dCPR / Zstruct fields (see units note above); m2 for area.
# ---------------------------------------------------------------------------
THRESHOLDS = {
    # --- structural Z (field mean_Zstruct_std) -------------------------------
    "Z_P40": 3.45,    # seg-009 P40 of mean_Zstruct_std
    "Z_P50": 3.56,    # seg-009 P50
    "Z_P75": 3.95,    # seg-009 P75
    "Z_P90": 4.42,    # seg-009 P90
    "Z_P95": 4.71,    # seg-009 P95
    "Z_P98": 5.21,    # seg-009 P98
    "Z_P99": 5.44,    # seg-009 P99 (case max 6.91)
    # --- co-polar change (field mean_dHH_dB, MAD-Z units) --------------------
    "DHH_SIGNED_P5": -3.309,    # seg-009 P5 of mean_dHH_dB (strong HH LOSS)
    "DHH_SIGNED_P25": -2.06,    # seg-009 P25
    "DHH_SIGNED_P90": 0.614,    # seg-009 P90 (top-decile HH GAIN in this case)
    "DHH_SIGNED_P95": 1.174,    # seg-009 P95
    "DHH_SIGNED_P99": 3.141,    # seg-009 P99
    "DHH_ABS_P40": 0.996,       # seg-009 P40 of |mean_dHH_dB|
    "DHH_ABS_P50": 1.279,       # seg-009 P50 of |dHH|
    "DHH_ABS_P75": 2.097,       # seg-009 P75
    "DHH_ABS_P90": 2.939,       # seg-009 P90
    "DHH_ABS_P95": 3.479,       # seg-009 P95
    "DHH_ABS_P99": 4.201,       # seg-009 P99
    "DHH_MAX_REF": 9.492,       # seg-009 case max (candidate id 6) — depth scaling anchor
    "DHH_MIN_REF": -5.118,      # seg-009 case min — depth scaling anchor
    # --- cross-polar change (field mean_dCPR_dB, MAD-Z units) ----------------
    # REAL seg-009 fact: dCPR is POSITIVE for every candidate (min +0.879) —
    # a monsoonal river-basin wetting signature. "Low HV change" is therefore
    # RELATIVE to the case distribution (below case P25), never absolute zero.
    "DCPR_MIN": 0.879,          # seg-009 case min of mean_dCPR_dB
    "DCPR_P10": 2.697,          # seg-009 P10
    "DCPR_P25": 3.096,          # seg-009 P25  -> "relative HV-stable" ceiling
    "DCPR_P50": 3.671,          # seg-009 P50
    "DCPR_P90": 4.816,          # seg-009 P90
    "DCPR_P95": 5.092,          # seg-009 P95 (case max 6.317)
    "DCPR_MAX": 6.317,          # seg-009 case max — depth scaling anchor
    # --- geometry ------------------------------------------------------------
    # REAL seg-009 fact: area/pixels is CONSTANT 10000.0 m2 for all 454
    # candidates (100 m x 100 m blocks, grid.pixelM 10 m x DOWNSAMPLE 10), so
    # the area/pixels "elongation proxy" carries ZERO morphological
    # information on this schema. TRACK_OR_BERM_FORMATION therefore requires
    # non-degenerate fill evidence and is otherwise hypothesis-only.
    "BLOCK_AREA_M2": 10000.0,   # seg-009 constant area/pixels ratio (all 454 candidates)
    "AREA_P75": 20000.0,        # seg-009 P75 of area_m2 (2 blocks)
    "AREA_P90": 30000.0,        # seg-009 P90
    "AREA_P95": 40000.0,        # seg-009 P95
    "AREA_P98": 50000.0,        # seg-009 P98 (= DISCRETE_MAX boundary, 5 blocks)
    "AREA_COMPACT_MAX": 20000.0,  # "compact" ceiling = seg-009 P75 of area_m2
    "AREA_REGIME_BOUNDARY": 50000.0,  # discrete/regime separation edge (physics.discreteMax)
    "FILL_RATIO_ELONG_MIN": 1.35,  # fill>1.35 would indicate sparse/elongated shape;
                                   # UNREACHABLE on the current schema (constant 1.0)
    # --- persistence / geo ----------------------------------------------------
    "ZFLAG_DEFAULT": 3.0,       # physics.zFlag of the pipeline (Z>3 clustering)
    "EPOCH_PERSIST_Z": 3.0,     # an epoch counts as persistent at |Z| >= zFlag
}

TAXONOMY_ORDER = [
    "NEW_HARD_SCATTERER",
    "STRUCTURE_OR_FOUNDATION",
    "VEGETATION_CLEARANCE",
    "FLOODING_OR_SURFACE_WATER",
    "SURFACE_DISTURBANCE_EXCAVATION",
    "TRACK_OR_BERM_FORMATION",
    "RIVERINE_DYNAMIC",
    "REGIME_ARTIFACT",
]
INSUFFICIENT = "INSUFFICIENT_EVIDENCE"
TAXONOMY = set(TAXONOMY_ORDER) | {INSUFFICIENT}

# ---------------------------------------------------------------------------
# TAXONOMY v2 — MILITARY-4 DOCTRINE. The full 8-signature physics is still
# computed for every candidate (the water/vegetation signatures are real
# evidence, not noise), but the OUTPUT contract is military-only:
#   primary  in MILITARY_ORDER or INSUFFICIENT_EVIDENCE — nothing else
#   role     FINDING | CONTEXT | INSUFFICIENT
#   context  {label, note} whenever a non-military class is the dominant
#            interpretation (or gated alongside a FINDING, as a caveat)
# A military FINDING requires: military gate passed, military depth strictly
# greater than every gated context depth (ties demote — zero false positives),
# depth >= 0.35, and the weak-magnitude gate cleared.
# ---------------------------------------------------------------------------
MILITARY_ORDER = [
    "NEW_HARD_SCATTERER",
    "STRUCTURE_OR_FOUNDATION",
    "SURFACE_DISTURBANCE_EXCAVATION",
    "TRACK_OR_BERM_FORMATION",
]
CONTEXT_ORDER = [
    "VEGETATION_CLEARANCE",
    "FLOODING_OR_SURFACE_WATER",
    "RIVERINE_DYNAMIC",
    "REGIME_ARTIFACT",
]
MILITARY = set(MILITARY_ORDER)
CONTEXT_CLASSES = set(CONTEXT_ORDER)

# Verified water-corridor context strings (Gate-6 extensions; a region/case
# label is a factual claim — LEARNINGS #35 — so RIVERINE_DYNAMIC is primary
# ONLY when the artifact itself carries a verified context, never guessed
# from lat/lon).
WATER_CONTEXTS = ("river_basin", "river", "water_corridor", "floodplain", "riverine")

# ---------------------------------------------------------------------------
# EVIDENCE FACTORS — the documented confidence rubric. Weights sum to 100.
# Each factor returns (score in [0,1], detail string citing real numbers).
# ---------------------------------------------------------------------------
EVIDENCE_FACTORS = {
    # evidence dimension        weight
    "z_magnitude": 25,               # structural Z vs seg-009 percentile ladder
    "dhh_strength": 20,              # |dHH| vs seg-009 |dHH| percentile ladder
    "polarimetric_consistency": 20,  # margin between best and runner-up class signature
    "multi_epoch_persistence": 15,   # epochPresence re-lock depth (0 if absent)
    "geo_verification": 10,          # Gate-6 geoAudit verdict (0 if absent)
    "area_coherence": 10,            # discrete-range position + degenerate-morphology cap
}


def _clamp01(x: float) -> float:
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def _fmt(x) -> str:
    return f"{x:.2f}"


def _num_set(c: dict) -> set:
    """Numbers that count as 'the candidate's own metrics' for self-check."""
    s = set()
    for k, nd in (("mean_dHH_dB", 2), ("mean_dCPR_dB", 2), ("mean_Zstruct_std", 2)):
        v = c.get(k)
        if isinstance(v, (int, float)):
            s.add(f"{v:.{nd}f}")
            s.add(f"{abs(v):.{nd}f}")
    a = c.get("area_m2")
    if isinstance(a, (int, float)):
        s.add(f"{a:.1f}")
        s.add(f"{a:.0f}")
        s.add(f"{a / 1000.0:.1f}")  # ha
    p = c.get("pixels_100m")
    if isinstance(p, int):
        s.add(str(p))
    return s


# ---------------------------------------------------------------------------
# Case context
# ---------------------------------------------------------------------------
def build_context(stats: dict) -> dict:
    clusters = stats.get("flaggedClusters", [])
    ratios = {round(c["area_m2"] / c["pixels_100m"], 3) for c in clusters
              if isinstance(c.get("area_m2"), (int, float)) and isinstance(c.get("pixels_100m"), int)
              and c.get("pixels_100m", 0) > 0}
    geo = stats.get("geoAudit") or {}
    geo_by_id = {}
    for g in geo.get("clusters", []) or []:
        if isinstance(g, dict) and "id" in g:
            geo_by_id[g["id"]] = g
    ep = (stats.get("epochPresence") or {}).get("candidates", {}) or {}
    ctx = {
        "zflag": float((stats.get("physics") or {}).get("zFlag", THRESHOLDS["ZFLAG_DEFAULT"])),
        "revisitDays": stats.get("revisitDays"),
        "block_ratio_unique": sorted(ratios),
        "morphology_degenerate": len(ratios) <= 1,   # elongation proxy carries no info
        "block_area": (sorted(ratios)[0] if len(ratios) == 1 else THRESHOLDS["BLOCK_AREA_M2"]),
        "geo_by_id": geo_by_id,
        "geo_present": bool(geo_by_id),
        "epoch_by_id": {str(k): v for k, v in ep.items()},
        "epoch_present": bool(ep),
        # verified factual context fields only (never derived from lat/lon):
        "region": stats.get("region"),
        "case_class": (geo.get("caseClass") or stats.get("caseClass")),
        "geo_context": geo.get("context"),
        "metric_gaps": [],
    }
    if not stats.get("geoAudit"):
        ctx["metric_gaps"].append("geoAudit missing — Gate-6 geofence audit not embedded in this artifact; border proximity evidence = 0 for every candidate")
    if not stats.get("epochPresence"):
        ctx["metric_gaps"].append("epochPresence missing — no multi-epoch persistence evidence (single pair); persistence factor = 0 for every candidate")
    if ctx["morphology_degenerate"]:
        ctx["metric_gaps"].append(
            f"area/pixels constant at {sorted(ratios)[0] if ratios else '?'} m2/block across all candidates — "
            "the area/pixels elongation proxy is DEGENERATE on this schema (area_m2 = pixels_100m x block area by "
            "construction in process_pair.py); TRACK_OR_BERM_FORMATION morphology is unverifiable; "
            "bbox or per-cluster shape moments would be needed")
    if ctx["region"] is None:
        ctx["metric_gaps"].append("region field null — no verified region naming in artifact")
    return ctx


def _has_water_context(ctx: dict) -> bool:
    """True only from VERIFIED factual fields in the artifact (LEARNINGS #35)."""
    for s in (ctx.get("geo_context"), ctx.get("case_class"), ctx.get("region")):
        if isinstance(s, str) and any(w in s.lower() for w in WATER_CONTEXTS):
            return True
    return False


# ---------------------------------------------------------------------------
# Class signature rules. Each returns (gate: bool, depth: float in [0,1],
# note: str). depth = mean of component depths, only meaningful when gate=True.
# All thresholds cite seg-009 percentiles (see THRESHOLDS comments).
# ---------------------------------------------------------------------------
def _sig_new_hard(c, th):
    dhh, dcp, z = c["mean_dHH_dB"], c["mean_dCPR_dB"], abs(c["mean_Zstruct_std"])
    gate = dhh >= th["DHH_SIGNED_P99"]  # HH gain above seg-009 P99 (+3.14)
    hh = _clamp01((dhh - th["DHH_SIGNED_P99"]) / (th["DHH_MAX_REF"] - th["DHH_SIGNED_P99"]))
    # CPR rise below case P50 supports a hard/dihedral gain (HH up more than HV)
    cpr = _clamp01((th["DCPR_P50"] - dcp) / th["DCPR_P50"])
    zs = _clamp01((z - th["Z_P75"]) / (th["Z_P99"] - th["Z_P75"]))
    return gate, 0.45 * hh + 0.30 * cpr + 0.25 * zs, (
        f"DeltaZ_HH {_fmt(dhh)} vs gate +{_fmt(th['DHH_SIGNED_P99'])} (seg-009 P99)")


def _sig_structure(c, th):
    dhh, dcp = c["mean_dHH_dB"], c["mean_dCPR_dB"]
    area = c["area_m2"]
    gate = (dhh >= th["DHH_SIGNED_P95"]      # HH gain above seg-009 P95 (+1.17)
            and dcp <= th["DCPR_P25"]        # relative HV-stable (seg-009 P25 +3.10)
            and area <= th["AREA_COMPACT_MAX"])  # compact = <= seg-009 P75 area (2 blocks)
    hh = _clamp01((dhh - th["DHH_SIGNED_P95"]) / (th["DHH_SIGNED_P99"] - th["DHH_SIGNED_P95"]))
    cpr = _clamp01((th["DCPR_P25"] - dcp) / th["DCPR_P25"])
    comp = 1.0 if area <= th["BLOCK_AREA_M2"] else 0.5  # 1 block vs 2 blocks (case P60 vs P75)
    return gate, 0.4 * hh + 0.35 * cpr + 0.25 * comp, (
        f"DeltaZ_HH {_fmt(dhh)} vs gate +{_fmt(th['DHH_SIGNED_P95'])} (P95), "
        f"DeltaZ_CPR {_fmt(dcp)} vs flat-ceiling +{_fmt(th['DCPR_P25'])} (P25), "
        f"{area:.0f} m2 vs compact-ceiling {th['AREA_COMPACT_MAX']:.0f} m2 (P75)")


def _sig_vegetation(c, th):
    dhh, dcp = c["mean_dHH_dB"], c["mean_dCPR_dB"]
    gate = (dhh >= th["DHH_SIGNED_P90"]      # HH gain above seg-009 P90 (+0.61)
            and dcp >= th["DCPR_P50"])       # CPR rise above case P50 (+3.67) = HV dropped
    hh = _clamp01((dhh - th["DHH_SIGNED_P90"]) / (th["DHH_SIGNED_P99"] - th["DHH_SIGNED_P90"]))
    cpr = _clamp01((dcp - th["DCPR_P50"]) / (th["DCPR_MAX"] - th["DCPR_P50"]))
    return gate, 0.5 * hh + 0.5 * cpr, (
        f"DeltaZ_HH {_fmt(dhh)} vs gate +{_fmt(th['DHH_SIGNED_P90'])} (P90), "
        f"DeltaZ_CPR {_fmt(dcp)} vs gate +{_fmt(th['DCPR_P50'])} (P50)")


def _sig_flooding(c, th):
    dhh, dcp = c["mean_dHH_dB"], c["mean_dCPR_dB"]
    gate = (dhh <= th["DHH_SIGNED_P25"]      # HH loss at/below seg-009 P25 (-2.06)
            and dcp >= th["DCPR_P25"])       # CPR rise above case P25 (+3.10)
    loss = _clamp01((th["DHH_SIGNED_P25"] - dhh) / (th["DHH_SIGNED_P25"] - th["DHH_MIN_REF"]))
    cpr = _clamp01((dcp - th["DCPR_P25"]) / (th["DCPR_MAX"] - th["DCPR_P25"]))
    return gate, 0.5 * loss + 0.5 * cpr, (
        f"DeltaZ_HH {_fmt(dhh)} vs gate {_fmt(th['DHH_SIGNED_P25'])} (P25), "
        f"DeltaZ_CPR {_fmt(dcp)} vs gate +{_fmt(th['DCPR_P25'])} (P25)")


def _sig_excavation(c, th):
    dhh, dcp, area = c["mean_dHH_dB"], c["mean_dCPR_dB"], c["area_m2"]
    adhh = abs(dhh)
    gate = (adhh <= th["DHH_ABS_P50"]        # HH roughly balanced (|dHH| <= seg-009 P50 1.28)
            and th["DCPR_P25"] <= dcp <= th["DCPR_P90"]  # moderate CPR rise (P25..P90)
            and area >= th["AREA_P75"])      # broad-ish (>= seg-009 P75 area, 2+ blocks)
    bal = _clamp01(1.0 - adhh / th["DHH_ABS_P50"])
    mid = 1.0 - abs(dcp - (th["DCPR_P25"] + th["DCPR_P90"]) / 2) / ((th["DCPR_P90"] - th["DCPR_P25"]) / 2)
    broad = _clamp01((area - th["AREA_P75"]) / (th["AREA_REGIME_BOUNDARY"] - th["AREA_P75"]))
    return gate, _clamp01(0.4 * bal + 0.3 * _clamp01(mid) + 0.3 * broad), (
        f"|DeltaZ_HH| {_fmt(adhh)} vs ceiling {_fmt(th['DHH_ABS_P50'])} (P50), "
        f"DeltaZ_CPR {_fmt(dcp)} in [+{_fmt(th['DCPR_P25'])}, +{_fmt(th['DCPR_P90'])}] (P25-P90), "
        f"{area:.0f} m2 vs broad floor {th['AREA_P75']:.0f} m2 (P75)")


def _sig_track(c, th, ctx):
    dhh, dcp, area, px = c["mean_dHH_dB"], c["mean_dCPR_dB"], c["area_m2"], c.get("pixels_100m")
    # Elongation evidence exists ONLY if fill ratio (area per block) exceeds the
    # elongation floor. On the current schema area = pixels x block area, so the
    # ratio is constant and this gate honestly fails everywhere (metric gap).
    elong_ok = False
    fill = None
    if isinstance(px, int) and px > 0 and ctx.get("block_area"):
        fill = area / (px * ctx["block_area"])
        elong_ok = fill >= th["FILL_RATIO_ELONG_MIN"] and not ctx["morphology_degenerate"]
    gate = elong_ok and dhh >= th["DHH_SIGNED_P90"] and dcp <= th["DCPR_P25"]
    hh = _clamp01((dhh - th["DHH_SIGNED_P90"]) / (th["DHH_SIGNED_P99"] - th["DHH_SIGNED_P90"]))
    cpr = _clamp01((th["DCPR_P25"] - dcp) / th["DCPR_P25"])
    depth = 0.5 * hh + 0.3 * cpr + 0.2 * _clamp01((fill or 1.0) - 1.0)
    note = (f"fill ratio {fill:.2f} vs elongation floor {th['FILL_RATIO_ELONG_MIN']:.2f}"
            if fill is not None else "fill ratio not computable (missing pixels_100m)")
    return gate, depth, note


def _sig_riverine(c, th, ctx):
    dhh, dcp = c["mean_dHH_dB"], c["mean_dCPR_dB"]
    # Primary RIVERINE_DYNAMIC requires a VERIFIED water-corridor context in the
    # artifact itself (geoAudit.context / verified case class / verified region).
    # Without it the signature may look water-like but the corridor context is
    # an unverifiable claim -> gate fails (hypothesis-only).
    water_ctx = _has_water_context(ctx)
    gate = water_ctx and dhh <= th["DHH_SIGNED_P25"] and dcp >= th["DCPR_P25"]
    loss = _clamp01((th["DHH_SIGNED_P25"] - dhh) / (th["DHH_SIGNED_P25"] - th["DHH_MIN_REF"]))
    cpr = _clamp01((dcp - th["DCPR_P25"]) / (th["DCPR_MAX"] - th["DCPR_P25"]))
    return gate, 0.5 * loss + 0.5 * cpr, (
        f"verified water-corridor context={'yes' if water_ctx else 'NO'} in artifact; "
        f"DeltaZ_HH {_fmt(dhh)} (gate {_fmt(th['DHH_SIGNED_P25'])}, P25), DeltaZ_CPR {_fmt(dcp)} (gate +{_fmt(th['DCPR_P25'])}, P25)")


def _sig_regime(c, th, _ctx):
    area, z = c["area_m2"], abs(c["mean_Zstruct_std"])
    # Boundary cases only: sits exactly at the discrete/regime separation edge
    # (>= 50,000 m2 = case P98 = 5 blocks) with only moderate structure
    # (Z < seg-009 P75 3.95). Stronger Z on the boundary is classified on merit.
    gate = area >= th["AREA_REGIME_BOUNDARY"] and z < th["Z_P75"]
    return gate, 1.0 if gate else 0.0, (
        f"area {area:.0f} m2 vs regime boundary {th['AREA_REGIME_BOUNDARY']:.0f} m2 (P98), "
        f"Z {_fmt(z)} vs {_fmt(th['Z_P75'])} (P75)")


SIGNATURES = {
    "NEW_HARD_SCATTERER": _sig_new_hard,
    "STRUCTURE_OR_FOUNDATION": _sig_structure,
    "VEGETATION_CLEARANCE": _sig_vegetation,
    "FLOODING_OR_SURFACE_WATER": _sig_flooding,
    "SURFACE_DISTURBANCE_EXCAVATION": _sig_excavation,
    "TRACK_OR_BERM_FORMATION": _sig_track,
    "RIVERINE_DYNAMIC": _sig_riverine,
    "REGIME_ARTIFACT": _sig_regime,
}


# ---------------------------------------------------------------------------
# Evidence factors
# ---------------------------------------------------------------------------
def _f_z_magnitude(c, th, ctx):
    z = abs(c["mean_Zstruct_std"])
    for lo, sc in ((th["Z_P50"], 0.25), (th["Z_P75"], 0.45), (th["Z_P90"], 0.65),
                   (th["Z_P95"], 0.80), (th["Z_P98"], 0.90)):
        if z < lo:
            return sc, f"|Zstruct| {_fmt(z)} below seg-009 ladder step {_fmt(lo)}"
    return 1.0, f"|Zstruct| {_fmt(z)} at/above seg-009 P98 ({_fmt(th['Z_P98'])})"


def _f_dhh_strength(c, th, ctx):
    a = abs(c["mean_dHH_dB"])
    ladder = ((th["DHH_ABS_P50"], 0.2), (th["DHH_ABS_P75"], 0.4), (th["DHH_ABS_P90"], 0.6),
              (th["DHH_ABS_P95"], 0.8), (th["DHH_ABS_P99"], 0.9))
    for lo, sc in ladder:
        if a < lo:
            return sc, f"|DeltaZ_HH| {_fmt(a)} below seg-009 ladder step {_fmt(lo)}"
    return 1.0, f"|DeltaZ_HH| {_fmt(a)} at/above seg-009 P99 ({_fmt(th['DHH_ABS_P99'])})"


def _f_pol_consistency(c, th, ctx, margin):
    if margin >= 0.30:
        return 1.0, f"class-signature margin {_fmt(margin)} (unambiguous separation from runner-up)"
    if margin >= 0.15:
        return 0.7, f"class-signature margin {_fmt(margin)} (clear but not wide)"
    if margin > 0.05:
        return 0.4, f"class-signature margin {_fmt(margin)} (top-2 interpretations nearly tie)"
    return 0.15, f"class-signature margin {_fmt(margin)} (ambiguous polarimetric signature)"


def _f_persistence(c, th, ctx):
    ep = ctx["epoch_by_id"].get(str(c["id"]))
    if ep is None:
        if ctx["epoch_present"]:
            return 0.0, f"candidate id {c['id']} absent from epochPresence map"
        return 0.0, "no multi-epoch evidence in artifact (epochPresence missing — single pair)"
    n = sum(1 for v in ep.values() if isinstance(v, (int, float)) and abs(v) >= th["EPOCH_PERSIST_Z"])
    sc = {0: 0.0, 1: 0.4, 2: 0.8}.get(n, 1.0)
    return sc, f"{n} independent epoch(s) with |Z| >= {_fmt(th['EPOCH_PERSIST_Z'])} in epochPresence"


def _f_geo(c, th, ctx):
    g = ctx["geo_by_id"].get(c["id"])
    if g is None:
        if ctx["geo_present"]:
            return 0.0, f"candidate id {c['id']} absent from geoAudit cluster list"
        return 0.0, "Gate-6 geoAudit absent from artifact — in-country / border-proximity unknown (lat/lon NOT used to guess)"
    if g.get("inCountry") is True:
        d = g.get("nearestBorder_km")
        return 1.0, ("geoAudit: in-country" + (f", nearest border {_fmt(d)} km" if isinstance(d, (int, float)) else ""))
    if g.get("inCountry") is False:
        d = g.get("nearestBorder_km")
        return 0.3, ("geoAudit: OUT of country" + (f", nearest border {_fmt(d)} km" if isinstance(d, (int, float)) else ""))
    return 0.0, "geoAudit verdict present but not a boolean inCountry — treated as unverified"


def _f_area(c, th, ctx):
    a = c["area_m2"]
    if not isinstance(a, (int, float)):
        return 0.0, "area_m2 missing"
    sc, parts = 0.4, ["discrete-range baseline 0.4"]
    if a <= th["AREA_COMPACT_MAX"]:
        sc += 0.4
        parts.append(f"compact (<= {th['AREA_COMPACT_MAX']:.0f} m2 = seg-009 P75) +0.4")
    if a < th["AREA_REGIME_BOUNDARY"]:
        sc += 0.2
        parts.append(f"strictly inside discrete range (< {th['AREA_REGIME_BOUNDARY']:.0f} m2 = P98 boundary) +0.2")
    else:
        parts.append(f"at discrete/regime boundary ({a:.0f} m2) — no interior bonus")
    if ctx["morphology_degenerate"]:
        parts.append("morphology unverifiable (area/pixels constant) — no shape evidence")
    return min(1.0, sc), "; ".join(parts)


FACTOR_FNS = {}  # filled in classify_candidate (needs margin for pol factor)


# ---------------------------------------------------------------------------
# Reasoning builders — every string embeds the candidate's OWN numbers.
# ---------------------------------------------------------------------------
CLASS_BASIS = {
    "NEW_HARD_SCATTERER":
        "HH gained far more than cross-pol — consistent with new hard structure or a metal-rich change (dihedral/corner geometry brightens co-pol first)",
    "STRUCTURE_OR_FOUNDATION":
        "moderate HH gain on a compact footprint with HV roughly stable — consistent with a low structure or foundation pad whose roughness did not change",
    "VEGETATION_CLEARANCE":
        "HH rose while CPR rose (HV dropped relative to HH) — consistent with canopy/vegetation removal exposing a brighter rough surface",
    "FLOODING_OR_SURFACE_WATER":
        "HH dropped strongly while CPR rose — the smooth-surface/specular signature of standing water or a freshly inundated smooth surface",
    "SURFACE_DISTURBANCE_EXCAVATION":
        "HH roughly balanced with a moderate CPR rise on a broad footprint — consistent with surface roughening/disturbance (excavation, grading, scarring) without net structure",
    "TRACK_OR_BERM_FORMATION":
        "HH gain with HV stable and elongated-cluster geometry — consistent with a track, berm or linear earthwork",
    "RIVERINE_DYNAMIC":
        "water-like signature inside a verified water corridor — consistent with channel migration, sandbar or bank processes",
    "REGIME_ARTIFACT":
        "footprint sits at the discrete/regime separation boundary with only moderate Z — may be the tail of a broad surface-state shift rather than a discrete object",
    INSUFFICIENT:
        "evidence is too weak or ambiguous to favour one interpretation",
}


def _counter_evidence(cls, c, th, ctx):
    """Numeric 'why ranked lower' clause for a runner-up hypothesis."""
    dhh, dcp, z = c["mean_dHH_dB"], c["mean_dCPR_dB"], abs(c["mean_Zstruct_std"])
    area = c["area_m2"]
    if cls == "NEW_HARD_SCATTERER":
        if dhh < th["DHH_SIGNED_P99"]:
            return (f"hard-scatterer gate needs DeltaZ_HH >= +{_fmt(th['DHH_SIGNED_P99'])} "
                    f"(seg-009 P99); candidate has {_fmt(dhh)}")
        return f"CPR rise {_fmt(dcp)} at/above case P50 +{_fmt(th['DCPR_P50'])} argues a surface process, not a pure new hard scatterer"
    if cls == "STRUCTURE_OR_FOUNDATION":
        fails = []
        if dhh < th["DHH_SIGNED_P95"]:
            fails.append(f"DeltaZ_HH {_fmt(dhh)} < +{_fmt(th['DHH_SIGNED_P95'])} (P95)")
        if dcp > th["DCPR_P25"]:
            fails.append(f"DeltaZ_CPR {_fmt(dcp)} > +{_fmt(th['DCPR_P25'])} (P25) — HV did not stay stable")
        if area > th["AREA_COMPACT_MAX"]:
            fails.append(f"{area:.0f} m2 exceeds the compact ceiling {th['AREA_COMPACT_MAX']:.0f} m2 (P75)")
        return "; ".join(fails) if fails else "outranked by a class with a stronger numeric match"
    if cls == "VEGETATION_CLEARANCE":
        if dhh < th["DHH_SIGNED_P90"]:
            return (f"vegetation clearance needs an HH gain >= +{_fmt(th['DHH_SIGNED_P90'])} "
                    f"(seg-009 P90); candidate DeltaZ_HH is {_fmt(dhh)} — no HH gain from canopy removal")
        return (f"DeltaZ_CPR {_fmt(dcp)} below case P50 +{_fmt(th['DCPR_P50'])} — "
                f"insufficient relative HV drop for clearance")
    if cls == "FLOODING_OR_SURFACE_WATER":
        if dhh > th["DHH_SIGNED_P25"]:
            return (f"flood gate needs DeltaZ_HH <= {_fmt(th['DHH_SIGNED_P25'])} (seg-009 P25); "
                    f"candidate has {_fmt(dhh)} — HH did not drop enough for a smooth-water surface")
        return f"DeltaZ_CPR {_fmt(dcp)} below +{_fmt(th['DCPR_P25'])} (P25) — CPR did not rise enough"
    if cls == "SURFACE_DISTURBANCE_EXCAVATION":
        fails = []
        if abs(dhh) > th["DHH_ABS_P50"]:
            fails.append(f"|DeltaZ_HH| {_fmt(abs(dhh))} > {_fmt(th['DHH_ABS_P50'])} (P50) — HH not balanced")
        if not (th["DCPR_P25"] <= dcp <= th["DCPR_P90"]):
            fails.append(f"DeltaZ_CPR {_fmt(dcp)} outside the moderate band [+{_fmt(th['DCPR_P25'])}, +{_fmt(th['DCPR_P90'])}]")
        if area < th["AREA_P75"]:
            fails.append(f"{area:.0f} m2 below the broad floor {th['AREA_P75']:.0f} m2 (P75)")
        return "; ".join(fails) if fails else "outranked by a class with a stronger numeric match"
    if cls == "TRACK_OR_BERM_FORMATION":
        return (f"no elongation evidence: area/pixels is constant "
                f"({th['BLOCK_AREA_M2']:.1f} m2/block) across this artifact, so cluster shape is "
                f"unverifiable; numeric gate DeltaZ_HH {_fmt(dhh)} vs +{_fmt(th['DHH_SIGNED_P90'])} (P90)")
    if cls == "RIVERINE_DYNAMIC":
        return ("no verified water-corridor context in the artifact (geoAudit/context absent; "
                f"lat/lon never used to guess geography); water-like numeric depth: DeltaZ_HH {_fmt(dhh)}, DeltaZ_CPR {_fmt(dcp)}")
    if cls == "REGIME_ARTIFACT":
        return (f"area {area:.0f} m2 below the {th['AREA_REGIME_BOUNDARY']:.0f} m2 (P98) regime boundary "
                f"or Z {_fmt(z)} at/above case P75 {_fmt(th['Z_P75'])}")
    return "numeric match weaker than the top-ranked interpretation"


def _metric_prefix(c, ctx):
    dhh, dcp, z = c["mean_dHH_dB"], c["mean_dCPR_dB"], abs(c["mean_Zstruct_std"])
    area, px = c["area_m2"], c.get("pixels_100m")
    geo = ""
    g = ctx["geo_by_id"].get(c["id"])
    if g is not None:
        geo = f", geoAudit inCountry={g.get('inCountry')}"
        if isinstance(g.get("nearestBorder_km"), (int, float)):
            geo += f" at {_fmt(g['nearestBorder_km'])} km from border"
    return (f"[DeltaZ_HH {_fmt(dhh)}, DeltaZ_CPR {_fmt(dcp)}, |Zstruct| {_fmt(z)} MAD-Z, "
            f"{area:.0f} m2 / {px if px is not None else '?'}x100 m blocks{geo}]")


def _likelihood(score: float) -> str:
    if score >= 0.75:
        return "high"
    if score >= 0.50:
        return "moderate"
    if score >= 0.35:
        return "low"
    return "possible"


# ---------------------------------------------------------------------------
# Core classification
# ---------------------------------------------------------------------------
def classify_candidate(c: dict, ctx: dict) -> dict:
    th = THRESHOLDS
    miss = [k for k in ("mean_dHH_dB", "mean_dCPR_dB", "mean_Zstruct_std", "area_m2")
            if not isinstance(c.get(k), (int, float))]
    if miss:
        return {
            "primary": INSUFFICIENT,
            "role": "INSUFFICIENT",
            "context": None,
            "confidence": "LOW",
            "confidencePct": 0,
            "confidenceCaps": ["required metric fields missing: " + ", ".join(miss)],
            "evidence": {name: {"score": 0.0, "weight": w, "contribution": 0.0,
                                "detail": f"not computable — missing {', '.join(miss)}"}
                         for name, w in sorted(EVIDENCE_FACTORS.items())},
            "signatureScores": {},
            "signatureMargin": 0.0,
            "hypotheses": [],
            "thresholdsVersion": THRESHOLDS_SOURCE,
        }

    # 1) signature scores for every taxonomy class (deterministic order)
    scores, notes = {}, {}
    for cls in TAXONOMY_ORDER:
        if cls == "TRACK_OR_BERM_FORMATION":
            gate, depth, note = _sig_track(c, th, ctx)
        elif cls == "RIVERINE_DYNAMIC":
            gate, depth, note = _sig_riverine(c, th, ctx)
        elif cls == "REGIME_ARTIFACT":
            gate, depth, note = _sig_regime(c, th, ctx)
        else:
            gate, depth, note = SIGNATURES[cls](c, th)
        scores[cls] = round(depth, 4) if gate else 0.0
        notes[cls] = (gate, depth, note)

    ranked = sorted(TAXONOMY_ORDER, key=lambda k: (-scores[k], TAXONOMY_ORDER.index(k)))
    best, second = ranked[0], ranked[1]
    margin = round(scores[best] - scores[second], 4)

    # 2) military-4 doctrine: rank military and context signatures separately
    mil_ranked = sorted((k for k in MILITARY_ORDER if scores[k] > 0),
                        key=lambda k: (-scores[k], MILITARY_ORDER.index(k)))
    ctx_ranked = sorted((k for k in CONTEXT_ORDER if scores[k] > 0),
                        key=lambda k: (-scores[k], CONTEXT_ORDER.index(k)))
    best_mil = mil_ranked[0] if mil_ranked else None
    best_mil_score = scores[best_mil] if best_mil is not None else 0.0
    best_ctx = ctx_ranked[0] if ctx_ranked else None
    best_ctx_score = scores[best_ctx] if best_ctx is not None else 0.0

    # 3) INSUFFICIENT_EVIDENCE magnitude gate (unchanged physics)
    weak_mag = (abs(c["mean_dHH_dB"]) < th["DHH_ABS_P40"]        # seg-009 P40 of |dHH|
                and abs(c["mean_Zstruct_std"]) < th["Z_P40"])     # seg-009 P40 of Z

    caps, primary, role, context = [], INSUFFICIENT, "INSUFFICIENT", None
    if best_mil is not None and best_mil_score > best_ctx_score:
        # the military interpretation outranks every gated context class
        primary = best_mil
        if best_mil_score < 0.35 or weak_mag:
            role = "INSUFFICIENT"
            caps.append(("weak magnitude gate: |DeltaZ_HH| %.2f < P40 %.2f and |Zstruct| %.2f < P40 %.2f"
                         % (abs(c["mean_dHH_dB"]), th["DHH_ABS_P40"], abs(c["mean_Zstruct_std"]), th["Z_P40"]))
                        if weak_mag else
                        f"military signature score {_fmt(best_mil_score)} < 0.35 depth floor")
        else:
            role = "FINDING"
            if best_ctx is not None:
                context = {"label": best_ctx, "note": CLASS_BASIS[best_ctx]}
                caps.append(f"context caveat: {best_ctx} gate also satisfied (depth "
                            f"{_fmt(best_ctx_score)}) but outranked by the military signature")
    elif best_ctx is not None:
        # context-dominant: a non-military interpretation is the strongest, or
        # ties the military one — ties demote (zero-false-positive doctrine)
        role = "CONTEXT"
        context = {"label": best_ctx, "note": CLASS_BASIS[best_ctx]}
        mil_note = (f"best military class {best_mil} depth {_fmt(best_mil_score)}"
                    if best_mil is not None else "no military class gate satisfied")
        caps.append(f"context demotion: {best_ctx} signature depth {_fmt(best_ctx_score)} >= "
                    f"best military signature ({mil_note}) — reported as context, never a military finding")
    else:
        caps.append("no taxonomy class gate satisfied")

    # 4) evidence factors
    ev = {}
    z_sc, z_det = _f_z_magnitude(c, th, ctx)
    ev["z_magnitude"] = (z_sc, z_det)
    h_sc, h_det = _f_dhh_strength(c, th, ctx)
    ev["dhh_strength"] = (h_sc, h_det)
    p_sc, p_det = _f_pol_consistency(c, th, ctx, margin)
    ev["polarimetric_consistency"] = (p_sc, p_det)
    s_sc, s_det = _f_persistence(c, th, ctx)
    ev["multi_epoch_persistence"] = (s_sc, s_det)
    g_sc, g_det = _f_geo(c, th, ctx)
    ev["geo_verification"] = (g_sc, g_det)
    a_sc, a_det = _f_area(c, th, ctx)
    ev["area_coherence"] = (a_sc, a_det)

    pct = 0.0
    ev_out = {}
    for name, w in sorted(EVIDENCE_FACTORS.items(), key=lambda kv: -kv[1]):
        sc, det = ev[name]
        pct += w * sc
        ev_out[name] = {"score": round(sc, 3), "weight": w,
                        "contribution": round(w * sc, 2), "detail": det}

    # 5) honesty caps
    if primary == INSUFFICIENT:
        pct = min(pct, 40.0)
        caps.append("cap 40: non-FINDING verdicts (INSUFFICIENT / CONTEXT-demoted) never exceed LOW band")
    if ev["multi_epoch_persistence"][0] == 0.0:
        pct = min(pct, 68.0)
        caps.append("cap 68: no multi-epoch persistence evidence (single pair) — HIGH unreachable")
    if ev["geo_verification"][0] == 0.0:
        pct = min(pct, 62.0)
        caps.append("cap 62: no Gate-6 geoAudit in artifact — border proximity unverified")
    pct = int(round(max(0.0, min(100.0, pct))))
    confidence = "HIGH" if pct >= 70 else ("MODERATE" if pct >= 45 else "LOW")

    # 6) hypotheses — military first; context demotions explained; runners ranked
    hyps = []
    if role == "FINDING":
        gate, depth, note = notes[primary]
        persist_note = ("multi-epoch persistence not verifiable from this artifact (single pair)"
                        if not ctx["epoch_present"]
                        else _f_persistence(c, th, ctx)[1])
        hyps.append({
            "rank": 1,
            "label": primary,
            "likelihood": _likelihood(scores[primary]),
            "reasoning": f"{_metric_prefix(c, ctx)} {CLASS_BASIS[primary]}. "
                         f"Gate evidence: {note}. {persist_note}.",
        })
        runners = [k for k in ranked[1:]
                   if k != primary and k not in CONTEXT_CLASSES and scores[k] >= 0.25][:2]
        for i, k in enumerate(runners, start=2):
            hyps.append({
                "rank": i,
                "label": k,
                "likelihood": _likelihood(scores[k]),
                "reasoning": f"{_metric_prefix(c, ctx)} {CLASS_BASIS[k]} — ranked {i} "
                             f"(signature depth {_fmt(scores[k])} vs {_fmt(scores[primary])}): "
                             f"{_counter_evidence(k, c, th, ctx)}.",
            })
        if context is not None and len(hyps) < 4:
            k = context["label"]
            hyps.append({
                "rank": len(hyps) + 1,
                "label": k,
                "likelihood": "possible",
                "reasoning": f"{_metric_prefix(c, ctx)} {CLASS_BASIS[k]} — demoted to CONTEXT "
                             f"(signature depth {_fmt(scores[k])} below the military depth "
                             f"{_fmt(scores[primary])}); never a military finding.",
            })
        # river corridor caveat: water-like signature but geo context unverifiable
        if (context is None and len(hyps) < 4
                and c["mean_dHH_dB"] <= th["DHH_SIGNED_P25"] and c["mean_dCPR_dB"] >= th["DCPR_P25"]):
            hyps.append({
                "rank": len(hyps) + 1,
                "label": "RIVERINE_DYNAMIC",
                "likelihood": "possible",
                "reasoning": f"{_metric_prefix(c, ctx)} water-corridor context (channel migration / "
                             f"sandbar dynamics) cannot be verified from this artifact — no geoAudit "
                             f"context field; lat/lon never used to guess geography.",
            })
    elif role == "CONTEXT":
        k = context["label"]
        gate, depth, note = notes[k]
        hyps.append({
            "rank": 1,
            "label": k,
            "likelihood": _likelihood(scores[k]),
            "reasoning": f"{_metric_prefix(c, ctx)} {CLASS_BASIS[k]}. CONTEXT DEMOTION — "
                         f"gate evidence: {note}. The military mission reports water / vegetation "
                         f"/ river / regime signatures as context, never as findings.",
        })
        for i, mk in enumerate(mil_ranked[:2], start=2):
            hyps.append({
                "rank": i,
                "label": mk,
                "likelihood": "possible",
                "reasoning": f"{_metric_prefix(c, ctx)} {CLASS_BASIS[mk]} — rejected as a finding: "
                             f"military signature depth {_fmt(scores[mk])} does not exceed the "
                             f"{k} context depth {_fmt(scores[k])} (zero-false-positive doctrine); "
                             f"{_counter_evidence(mk, c, th, ctx)}.",
            })
    else:
        # INSUFFICIENT: rank the least-unlikely MILITARY interpretations, honestly capped
        th_order = [k for k in MILITARY_ORDER if k != "TRACK_OR_BERM_FORMATION"]
        affinity = {}
        for k in th_order:
            _gate, depth, _n = SIGNATURES[k](c, th)
            affinity[k] = depth  # depth regardless of gate = raw affinity
        aff_ranked = sorted(th_order, key=lambda k: (-affinity[k], th_order.index(k)))[:3]
        for i, k in enumerate(aff_ranked, start=1):
            hyps.append({
                "rank": i,
                "label": k,
                "likelihood": "possible",
                "reasoning": f"{_metric_prefix(c, ctx)} {CLASS_BASIS[k]} — listed only as a ranked "
                             f"possibility (affinity {_fmt(affinity[k])}); primary verdict stays "
                             f"{INSUFFICIENT}: {_counter_evidence(k, c, th, ctx)}.",
            })
    # guarantee 2-4 ranked hypotheses
    if len(hyps) < 2:
        alt = second if second != primary else ranked[1]
        hyps.append({
            "rank": len(hyps) + 1,
            "label": alt,
            "likelihood": "possible",
            "reasoning": f"{_metric_prefix(c, ctx)} alternative kept on record but NOT supported "
                         f"by this candidate's numbers ({CLASS_BASIS[alt]}): "
                         f"{_counter_evidence(alt, c, th, ctx)}.",
        })
    hyps = hyps[:4]

    return {
        "primary": primary,
        "role": role,
        "context": context,
        "confidence": confidence,
        "confidencePct": pct,
        "confidenceCaps": caps,
        "evidence": ev_out,
        "signatureScores": {k: scores[k] for k in TAXONOMY_ORDER},
        "signatureMargin": margin,
        "hypotheses": hyps,
        "thresholdsVersion": THRESHOLDS_SOURCE,
    }


def classify_stats(stats: dict) -> dict:
    """Classify every flaggedCluster of a stats artifact. Returns a new dict
    (input is not mutated). Regime patches are NOT classified — process_pair.py
    already separated them as broad-surface regime, not discrete candidates."""
    out = json.loads(json.dumps(stats))  # deep copy, preserves key order
    ctx = build_context(stats)
    meta = {
        "tool": "scripts/realdata/classify.py",
        "version": CLASSIFIER_VERSION,
        "deterministic": True,
        "taxonomy": {
            "primaryClasses": list(MILITARY_ORDER),
            "contextClasses": list(CONTEXT_ORDER),
            "doctrine": ("military-activity findings only: classification.primary is always a "
                         "military class or INSUFFICIENT_EVIDENCE; water / vegetation / riverine "
                         "/ regime signatures are demoted to classification.context and never "
                         "promoted to a finding"),
            "findingBar": ("military gate passed AND military depth > every gated context depth "
                           "(ties demote) AND depth >= 0.35 AND weak-magnitude gate cleared"),
        },
        "thresholdsSource": THRESHOLDS_SOURCE,
        "thresholds": THRESHOLDS,
        "evidenceFactors": dict(sorted(EVIDENCE_FACTORS.items(), key=lambda kv: -kv[1])),
        "confidenceBands": {"HIGH": ">= 70", "MODERATE": "45-69", "LOW": "< 45"},
        "honestyCaps": [
            "INSUFFICIENT_EVIDENCE primary -> confidencePct <= 40 (LOW)",
            "no multi-epoch persistence evidence (epochPresence absent) -> confidencePct <= 68",
            "no Gate-6 geoAudit in artifact -> confidencePct <= 62",
        ],
        "unitsNote": ("mean_dHH_dB / mean_dCPR_dB carry MAD-standardized Z units (dz fields of "
                      "process_pair.py), not dB; reasoning strings label them MAD-Z. '_dB' is a "
                      "legacy schema mislabel — flagged, not silently renamed."),
        "geoPolicy": ("lat/lon are NEVER used to infer country or region; only geoAudit verdicts "
                      "embedded in the artifact are read; missing geoAudit = absent evidence"),
        "caseMetricGaps": ctx["metric_gaps"],
    }
    classified = 0
    for c in out.get("flaggedClusters", []):
        c["classification"] = classify_candidate(c, ctx)
        classified += 1
    out["classificationMeta"] = meta
    out["classifiedCount"] = classified
    role_counts, class_counts, ctx_counts = {}, {}, {}
    for c in out.get("flaggedClusters", []):
        cl = c.get("classification") or {}
        r = cl.get("role")
        role_counts[r] = role_counts.get(r, 0) + 1
        if r == "FINDING":
            class_counts[cl.get("primary")] = class_counts.get(cl.get("primary"), 0) + 1
        lab = (cl.get("context") or {}).get("label")
        if lab:
            ctx_counts[lab] = ctx_counts.get(lab, 0) + 1
    meta["roleCounts"] = role_counts
    meta["militaryClassCounts"] = class_counts
    meta["contextDemotionCounts"] = ctx_counts
    out["militaryFindingCount"] = int(sum(class_counts.values()))
    return out


# ---------------------------------------------------------------------------
# Self-check + summary
# ---------------------------------------------------------------------------
NUM_RE = re.compile(r"-?\d+(?:\.\d+)?")


def selfcheck(stats: dict) -> list:
    problems = []
    clusters = stats.get("flaggedClusters", [])
    for c in clusters:
        cl = c.get("classification")
        cid = c.get("id")
        if cl is None:
            problems.append(f"candidate {cid}: no classification block")
            continue
        if cl["primary"] not in TAXONOMY:
            problems.append(f"candidate {cid}: primary '{cl['primary']}' outside taxonomy")
        if cl["primary"] not in MILITARY and cl["primary"] != INSUFFICIENT:
            problems.append(f"candidate {cid}: primary '{cl['primary']}' is a context class — "
                            "taxonomy v2 forbids context primaries")
        role = cl.get("role")
        if role not in ("FINDING", "CONTEXT", "INSUFFICIENT"):
            problems.append(f"candidate {cid}: bad role '{role}'")
        if role == "FINDING" and cl["primary"] == INSUFFICIENT:
            problems.append(f"candidate {cid}: FINDING role with INSUFFICIENT primary")
        if role == "CONTEXT":
            lab = (cl.get("context") or {}).get("label")
            if lab not in CONTEXT_CLASSES:
                problems.append(f"candidate {cid}: CONTEXT role without valid context label ('{lab}')")
        if not (isinstance(cl["confidencePct"], int) and 0 <= cl["confidencePct"] <= 100):
            problems.append(f"candidate {cid}: confidencePct {cl['confidencePct']} outside [0,100]")
        if cl["confidence"] not in ("LOW", "MODERATE", "HIGH"):
            problems.append(f"candidate {cid}: bad confidence band {cl['confidence']}")
        n_h = len(cl["hypotheses"])
        if not (2 <= n_h <= 4):
            problems.append(f"candidate {cid}: {n_h} hypotheses (need 2-4)")
        own = _num_set(c)
        for h in cl["hypotheses"]:
            nums = set(NUM_RE.findall(h["reasoning"]))
            if not nums & own:
                problems.append(f"candidate {cid} hyp {h['rank']} ({h['label']}): reasoning cites no "
                                "numeric value from the candidate's own metrics")
        ranks = [h["rank"] for h in cl["hypotheses"]]
        if ranks != list(range(1, n_h + 1)):
            problems.append(f"candidate {cid}: hypothesis ranks {ranks} not 1..{n_h}")
    return problems


def print_summary(stats: dict, top_n: int = 10) -> None:
    clusters = stats.get("flaggedClusters", [])
    dist = {}
    for c in clusters:
        dist[c["classification"]["primary"]] = dist.get(c["classification"]["primary"], 0) + 1
    role = {}
    for c in clusters:
        role[c["classification"]["role"]] = role.get(c["classification"]["role"], 0) + 1
    band = {}
    for c in clusters:
        band[c["classification"]["confidence"]] = band.get(c["classification"]["confidence"], 0) + 1
    print(f"\nCLASS DISTRIBUTION (n={len(clusters)} real candidates, taxonomy v2 military-4)")
    for k in sorted(TAXONOMY, key=lambda x: -dist.get(x, 0)):
        if dist.get(k):
            print(f"  {k:<34} {dist[k]:>4}  ({100.0 * dist[k] / len(clusters):.1f}%)")
    print("ROLE COUNTS:", role)
    print("CONFIDENCE BANDS:", {k: band[k] for k in ("HIGH", "MODERATE", "LOW") if k in band})
    print(f"\nTOP-{top_n} BY CONFIDENCE (vision-audit queue)")
    for c in sorted(clusters, key=lambda x: (-x["classification"]["confidencePct"],
                                             -x["classification"]["signatureScores"].get(x["classification"]["primary"], 0)))[:top_n]:
        cl = c["classification"]
        h1 = cl["hypotheses"][0]
        print(f"  id {c['id']:>4}  {cl['confidence']:<8} {cl['confidencePct']:>3}%  {cl['primary']:<28} "
              f"@ ({c['lat']}, {c['lon']}) {c['area_m2']:.0f} m2")
        print(f"          H1 [{h1['likelihood']}] {h1['reasoning']}")
    print("\nPER-CLASS BEST CANDIDATE (vision-audit class representatives)")
    seen = set()
    for c in sorted(clusters, key=lambda x: (-x["classification"]["confidencePct"],
                                             -x["classification"]["signatureScores"].get(x["classification"]["primary"], 0))):
        p = c["classification"]["primary"]
        if p in seen:
            continue
        seen.add(p)
        cl = c["classification"]
        h1 = cl["hypotheses"][0]
        print(f"  {p:<34} id {c['id']:>4}  {cl['confidencePct']:>3}%  "
              f"[DeltaZ_HH {c['mean_dHH_dB']:.2f}, DeltaZ_CPR {c['mean_dCPR_dB']:.2f}, "
              f"Z {c['mean_Zstruct_std']:.2f}, {c['area_m2']:.0f} m2] @ ({c['lat']}, {c['lon']})")


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def classify_file(in_path: str, out_path: str | None = None) -> dict:
    stats = json.load(open(in_path))
    out = classify_stats(stats)
    if out_path is None:
        out_path = in_path + ".classified.json"
    with open(out_path, "w") as fh:
        json.dump(out, fh, indent=1)
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description="AEGIS-SAR deterministic candidate classifier")
    ap.add_argument("--stats", required=True, help="case stats JSON (process_pair.py schema)")
    ap.add_argument("--out", default=None, help="output path (default: <stats>.classified.json)")
    ap.add_argument("--summary", action="store_true", help="print class distribution + top-10")
    ap.add_argument("--selfcheck", action="store_true", help="run coverage/bounds/numeric-reasoning assertions")
    a = ap.parse_args()
    out = classify_file(a.stats, a.out)
    dest = a.out or (a.stats + ".classified.json")
    print(f"classified {out['classifiedCount']} candidates -> {dest}")
    if out["classificationMeta"]["caseMetricGaps"]:
        print("METRIC GAPS in this artifact:")
        for g in out["classificationMeta"]["caseMetricGaps"]:
            print("  -", g)
    if a.summary:
        print_summary(out)
    if a.selfcheck:
        problems = selfcheck(out)
        if problems:
            print(f"\nSELFCHECK FAILED — {len(problems)} problem(s):")
            for p in problems[:20]:
                print("  -", p)
            raise SystemExit(1)
        print(f"\nSELFCHECK PASSED: every candidate classified, confidencePct in [0,100], "
              f"all hypothesis reasonings cite candidate-own numbers, ranks 1..n, 2-4 hypotheses each.")


if __name__ == "__main__":
    main()
