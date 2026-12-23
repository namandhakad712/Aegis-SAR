"""v2.6 FOPEN physics kernel (Python port of src/lib/physics/engine.ts).

Pair evaluation T0 -> cycle N:
  Gate 1: radar geometry validity (layover slope > 30 deg, water, S-SAR
          transmit dead-range stripe)
  Gate 2: ~2 km regional background detrend (integral-image annulus
          approximation, radius 22 px ~ 880 m half-window) + dynamic robust
          OLS beta(L,S) moisture fit clamped to [0.45, 1.25]
  Z:      MAD Z-scoring (1.4826) of Z_struct = Z(dCPR) + 0.5 Z(dL_HH),
          Z_div = Z(dL_HH - beta dS_tot), Z_coh
  Class:  SUB_CANOPY_STRUCTURE vs CANOPY_CLEARING pixel triggers with the
          v2.6 thresholds (zStruct 2.8 / zDiv 2.3)

Pure NumPy, deterministic, no I/O (spec section 0 rule 5). The stress
injections (monsoon rain +2.9 dB L / +3.2 dB S, S-SAR dead stripe) are the
same fixed physics constants as the TS kernel.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from core.scene import (
    CycleGrids,
    DEAD_GAP_X0,
    DEAD_GAP_X1,
    GRID_H,
    GRID_W,
    MONSOON_BOOST_L_DB,
    MONSOON_BOOST_S_DB,
    MONSOON_CX,
    MONSOON_CY,
    MONSOON_COH_DROP,
    MONSOON_RX,
    MONSOON_RY,
    N_PIX,
    Scene,
    lin_to_db,
)

MAD_TO_SIGMA = 1.4826

# v2.6 default thresholds (types.ts DEFAULT_THRESHOLDS)
Z_STRUCT_THRESHOLD = 2.8
Z_DIV_THRESHOLD = 2.3
MIN_AREA_M2 = 600

BETA_CLAMP = (0.45, 1.25)
BETA_DEFAULT = 0.85

# Gate 2 annulus detrend half-window: 22 px * 20 m = 880 m ~ 2 km window
REGIONAL_BG_RADIUS_PX = 22


@dataclass
class StressConfig:
    monsoonRain: bool = False
    deadStripe: bool = False


@dataclass
class PairEvalResult:
    valid: np.ndarray            # Gate 1 validity mask (uint8)
    deadGapMask: np.ndarray      # S-SAR transmit dead-range stripe
    dLhh: np.ndarray            # detrended L-HH change (dB)
    dLhv: np.ndarray
    dCPR: np.ndarray            # detrended co/cross-pol ratio change
    dStot: np.ndarray
    dSvol: np.ndarray
    dCoh: np.ndarray            # coherence drop (base - current)
    dDiv: np.ndarray            # dL_HH - beta * dS_tot  (sub-canopy divergence)
    zStruct: np.ndarray
    zDiv: np.ndarray
    zCoh: np.ndarray
    beta: float
    cls: np.ndarray             # 0 none, 1 sub-canopy, 2 clearing (pre-Gate3/5)


def fast_regional_bg(
    arr: np.ndarray, valid_mask: np.ndarray, radius: int = REGIONAL_BG_RADIUS_PX
) -> np.ndarray:
    """O(N) integral-image local mean over a square window (port of
    fastRegionalBg). Invalid/NaN pixels contribute zero sum and zero count."""
    a = np.where((valid_mask > 0) & np.isfinite(arr), arr, 0.0)
    finite = ((valid_mask > 0) & np.isfinite(arr)).astype(np.int64)

    A = np.zeros((GRID_H + 1, GRID_W + 1))
    C = np.zeros((GRID_H + 1, GRID_W + 1), dtype=np.int64)
    A[1:, 1:] = a.reshape(GRID_H, GRID_W).cumsum(0).cumsum(1)
    C[1:, 1:] = finite.reshape(GRID_H, GRID_W).cumsum(0).cumsum(1)

    out = np.zeros(GRID_H * GRID_W)
    for y in range(GRID_H):
        y0 = max(0, y - radius)
        y1 = min(GRID_H, y + radius + 1)
        for x in range(GRID_W):
            x0 = max(0, x - radius)
            x1 = min(GRID_W, x + radius + 1)
            s = A[y1, x1] - A[y0, x1] - A[y1, x0] + A[y0, x0]
            c = C[y1, x1] - C[y0, x1] - C[y1, x0] + C[y0, x0]
            out[y * GRID_W + x] = s / c if c > 0 else 0.0
    return out


def compute_mad_z(arr: np.ndarray, valid_mask: np.ndarray) -> np.ndarray:
    """Robust median/MAD Z-scores (MAD -> sigma via 1.4826). Port of
    computeMadZ: samples every 2nd valid pixel; < 10 samples -> all-zero."""
    flat = arr.reshape(-1)
    vmask = (valid_mask.reshape(-1) > 0) & np.isfinite(flat)
    sample = flat[vmask][::2]
    if sample.size < 10:
        return np.zeros_like(flat)
    med = float(np.median(sample))
    mad = MAD_TO_SIGMA * float(np.median(np.abs(sample - med))) + 1e-4
    z = np.where(vmask, (flat - med) / mad, 0.0)
    return z


def fit_beta(det_stot: np.ndarray, det_lhh: np.ndarray, valid: np.ndarray) -> float:
    """Robust OLS beta(L, S) moisture slope on undisturbed pixels
    (|dS| < 4.5, |dL| < 4.5, every 3rd pixel), clamped [0.45, 1.25]."""
    flat_s = det_stot.reshape(-1)
    flat_l = det_lhh.reshape(-1)
    v = (valid.reshape(-1) > 0) & np.isfinite(flat_s) & np.isfinite(flat_l)
    sel = v & (np.abs(flat_s) < 4.5) & (np.abs(flat_l) < 4.5)
    sel = sel[::3]
    sx, ly = flat_s.reshape(-1)[::3][sel], flat_l.reshape(-1)[::3][sel]
    n = sx.size
    if n <= 50:
        return BETA_DEFAULT
    mean_x, mean_y = float(sx.mean()), float(ly.mean())
    cov = float(np.mean(sx * ly)) - mean_x * mean_y
    var_x = float(np.mean(sx * sx)) - mean_x * mean_x + 1e-4
    beta = cov / var_x
    return float(np.clip(beta, *BETA_CLAMP))


def evaluate_pair(
    scene: Scene,
    cycle_idx: int,
    apply_stress: bool,
    stress: StressConfig,
) -> PairEvalResult:
    """v2.6 pair evaluation T0 -> cycle_idx (port of engine.ts evaluatePair)."""
    base: CycleGrids = scene.cyclesData[0]
    curr: CycleGrids = scene.cyclesData[cycle_idx]

    valid = np.zeros(N_PIX, dtype=np.uint8)
    deadGapMask = np.zeros(N_PIX, dtype=np.uint8)

    xs = np.tile(np.arange(GRID_W), GRID_H)
    ys = np.repeat(np.arange(GRID_H), GRID_W)

    # Stress: S-SAR transmit dead-range stripe
    isDeadGap = (
        apply_stress
        & stress.deadStripe
        & (xs >= DEAD_GAP_X0)
        & (xs <= DEAD_GAP_X1)
    )
    deadGapMask[isDeadGap] = 1

    # Stress: monsoon rain cell (fixed physics constants)
    rainBoostL = np.zeros(N_PIX)
    rainBoostS = np.zeros(N_PIX)
    rainCohDrop = np.zeros(N_PIX)
    if apply_stress and stress.monsoonRain and cycle_idx > 0:
        rx = (xs - MONSOON_CX) / MONSOON_RX
        ry = (ys - MONSOON_CY) / MONSOON_RY
        cell = np.exp(-(rx * rx + ry * ry))
        rainBoostL = MONSOON_BOOST_L_DB * cell
        rainBoostS = MONSOON_BOOST_S_DB * cell
        rainCohDrop = MONSOON_COH_DROP * cell

    # Gate 1: geometry validity
    g1bad = (
        (scene.isLayover == 1)
        | (scene.isWater == 1)
        | (deadGapMask == 1)
    )
    valid = np.where(g1bad, 0, 1).astype(np.uint8)

    lhh0 = np.array([lin_to_db(v) for v in base.L_HH])
    lhv0 = np.array([lin_to_db(v) for v in base.L_HV])
    stot0 = np.array([lin_to_db(v) for v in base.S_TOT])
    svol0 = np.array([lin_to_db(v) for v in base.S_VOL])

    lhh1 = np.array([lin_to_db(v) for v in curr.L_HH]) + rainBoostL
    lhv1 = np.array([lin_to_db(v) for v in curr.L_HV]) + rainBoostL * 0.7
    # Unmasked dead gap -> S plunges to noise floor, faking divergence
    stot1 = np.where(isDeadGap, -32.0, np.array([lin_to_db(v) for v in curr.S_TOT]) + rainBoostS)
    svol1 = np.where(isDeadGap, -34.0, np.array([lin_to_db(v) for v in curr.S_VOL]) + rainBoostS * 0.9)
    coh1 = np.maximum(0.05, curr.COH - rainCohDrop)

    dLhh = lhh1 - lhh0
    dLhv = lhv1 - lhv0
    dCPR = (lhh1 - lhv1) - (lhh0 - lhv0)
    dStot = stot1 - stot0
    dSvol = svol1 - svol0
    dCoh = base.COH - coh1

    # Gate 2: regional background detrend
    bgLhh = fast_regional_bg(dLhh, valid)
    bgLhv = fast_regional_bg(dLhv, valid)
    bgCPR = fast_regional_bg(dCPR, valid)
    bgStot = fast_regional_bg(dStot, valid)
    bgSvol = fast_regional_bg(dSvol, valid)
    bgCoh = fast_regional_bg(dCoh, valid)
    detLhh, detLhv = dLhh - bgLhh, dLhv - bgLhv
    detCPR, detStot = dCPR - bgCPR, dStot - bgStot
    detSvol, detCoh = dSvol - bgSvol, dCoh - bgCoh

    # Robust OLS beta fit
    beta = fit_beta(detStot, detLhh, valid)

    # Dual-band sub-canopy divergence
    dDiv = detLhh - beta * detStot

    # MAD Z-scores
    zCPR = compute_mad_z(detCPR, valid)
    zLhh = compute_mad_z(detLhh, valid)
    zDiv = compute_mad_z(dDiv, valid)
    zCoh = compute_mad_z(detCoh, valid)
    zStruct = zCPR + 0.5 * zLhh

    # Pixel classification (pre-Gate3/5)
    cls = np.zeros(N_PIX, dtype=np.uint8)
    if cycle_idx > 0:
        g4_ok = ~((scene.isOsmRoad == 1) | (scene.isCropland == 1))
        isSubCanopy = (
            (valid > 0)
            & g4_ok
            & (zStruct > Z_STRUCT_THRESHOLD)
            & (zDiv > Z_DIV_THRESHOLD)
            & (np.abs(detSvol) < 1.8)
        )
        isClearing = (
            (valid > 0)
            & g4_ok
            & (detLhv < -1.9)
            & (detSvol < -1.9)
            & ((zCoh > 1.8) | (detLhv < -3.2))
        )
        cls = np.where(isClearing, 2, np.where(isSubCanopy, 1, 0)).astype(np.uint8)

    return PairEvalResult(
        valid=valid,
        deadGapMask=deadGapMask,
        dLhh=detLhh,
        dLhv=detLhv,
        dCPR=detCPR,
        dStot=detStot,
        dSvol=detSvol,
        dCoh=detCoh,
        dDiv=dDiv,
        zStruct=zStruct,
        zDiv=zDiv,
        zCoh=zCoh,
        beta=beta,
        cls=cls,
    )


__all__ = [
    "MAD_TO_SIGMA", "Z_STRUCT_THRESHOLD", "Z_DIV_THRESHOLD", "MIN_AREA_M2",
    "BETA_CLAMP", "BETA_DEFAULT", "REGIONAL_BG_RADIUS_PX",
    "StressConfig", "PairEvalResult",
    "fast_regional_bg", "compute_mad_z", "fit_beta", "evaluate_pair",
]
