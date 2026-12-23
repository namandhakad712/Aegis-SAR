"""Gate 3 persistence + Gate 5 morphology + Drop->Re-Lock state machine.

Python port of the v2.6 engine tail (src/lib/physics/engine.ts
runDetectionEngine): Gate 3 (2-cycle temporal persistence), Gate 5 (8-connected
components + min-area + linear-corridor morphology), phaseState
classification, and confidence scoring — the gate contracts the Sprint 3
fusion tests consume (spec section 4.1 Sprint 3 row).

Kept decoupled from any I/O (spec section 0 rule 5).
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from typing import Optional

import numpy as np

from core.physics import MIN_AREA_M2, PairEvalResult, StressConfig, evaluate_pair
from core.scene import GRID_H, GRID_W, N_PIX, PIXEL_M, Scene, lin_to_db


class PhaseState(str, Enum):
    """Drop->Re-Lock construction state machine (v2.6 contract)."""

    ACTIVE_EARTHWORK = "ACTIVE_EARTHWORK"
    PERSISTENT_ANOMALY = "PERSISTENT_ANOMALY"
    HARDENED_RELOCK = "HARDENED_RELOCK"


class AlertClass(str, Enum):
    SUB_CANOPY_STRUCTURE = "SUB_CANOPY_STRUCTURE"
    CANOPY_CLEARING_PAD = "CANOPY_CLEARING_PAD"
    LINEAR_CORRIDOR_CUT = "LINEAR_CORRIDOR_CUT"


# phi_relock per phaseState (spec section 2.4 item 3)
PHI_RELOCK = {
    PhaseState.HARDENED_RELOCK: 2.0,
    PhaseState.ACTIVE_EARTHWORK: 1.2,
    PhaseState.PERSISTENT_ANOMALY: 0.8,
}


@dataclass
class Alert:
    id: str
    alert_class: AlertClass
    phase_state: PhaseState
    confidence: float          # 0-99 (v2.6 contract)
    area_m2: float
    pixel_count: int
    bbox_min_x: int
    bbox_min_y: int
    bbox_max_x: int
    bbox_max_y: int
    centroid_px: tuple        # (px, py) in grid coords
    centroid_lat: float
    centroid_lon: float
    mean_z_struct: float
    mean_z_div: float
    mean_coh: float
    mean_d_lhh: float
    mean_d_svol: float
    pixels: list               # flat grid indices


@dataclass
class EngineResult:
    eval: PairEvalResult
    final_cls: np.ndarray
    alerts: list
    raw_trigger_px: int
    gate3_killed_px: int
    gate5_killed_px: int
    cue_efficiency: float


def gate3_persistence(
    curr_cls: np.ndarray,
    prev_cls: Optional[np.ndarray],
    prev_z_coh: Optional[np.ndarray],
    prev_z_struct: Optional[np.ndarray],
    cycle: int,
) -> tuple[np.ndarray, int]:
    """Gate 3: a trigger survives only if it also triggered (or showed a
    coherence/structure precursor) in the previous cycle. 1-cycle transients
    are killed. Port of the TS in-loop rule (drop->re-lock persistence)."""
    final = curr_cls.copy()
    killed = 0
    if cycle < 2 or prev_cls is None:
        return final, killed
    trig = curr_cls > 0
    prev_trig = prev_cls > 0
    prev_precursor = (prev_z_coh > 1.8) | (prev_z_struct > 1.6)
    dies = trig & ~(prev_trig | prev_precursor)
    killed = int(dies.sum())
    final[dies] = 0
    return final, killed


def connected_components(
    final_cls: np.ndarray, cls_value: int
) -> list[list[int]]:
    """8-connected components of pixels with class == cls_value.
    Returns each component's flat pixel list (scan order start)."""
    grid = final_cls.reshape(GRID_H, GRID_W)
    visited = np.zeros((GRID_H, GRID_W), dtype=bool)
    comps = []
    dx8 = [-1, 0, 1, -1, 1, -1, 0, 1]
    dy8 = [-1, -1, -1, 0, 0, 1, 1, 1]
    for y in range(GRID_H):
        for x in range(GRID_W):
            if visited[y, x] or grid[y, x] != cls_value:
                continue
            stack = [(y, x)]
            visited[y, x] = True
            comp = []
            while stack:
                cy, cx = stack.pop()
                comp.append(cy * GRID_W + cx)
                for d in range(8):
                    ny, nx = cy + dy8[d], cx + dx8[d]
                    if (
                        0 <= ny < GRID_H
                        and 0 <= nx < GRID_W
                        and not visited[ny, nx]
                        and grid[ny, nx] == cls_value
                    ):
                        visited[ny, nx] = True
                        stack.append((ny, nx))
            comps.append(comp)
    return comps


def classify_phase_state(mean_coh: float, prev_coh: float) -> PhaseState:
    """Drop->Re-Lock state machine (v2.6): a coherence re-lock from a
    dropped previous cycle marks HARDENED_RELOCK; a still-dropped cluster
    is ACTIVE_EARTHWORK; anything else is PERSISTENT_ANOMALY."""
    if mean_coh >= 0.62 and prev_coh < 0.48:
        return PhaseState.HARDENED_RELOCK
    if mean_coh < 0.48:
        return PhaseState.ACTIVE_EARTHWORK
    return PhaseState.PERSISTENT_ANOMALY


def run_detection_engine(
    scene: Scene,
    cycle: int,
    stress: Optional[StressConfig] = None,
    min_area_m2: float = MIN_AREA_M2,
) -> EngineResult:
    """Full v2.6 pipeline: pair evaluation + Gate 3 + Gate 5 + alerts.

    Deterministic; the same inputs produce the same alerts as the TS kernel
    contract (gate kill counts, alert classes, phase states).
    """
    stress = stress or StressConfig()
    curr = evaluate_pair(scene, cycle, True, stress)
    prev = evaluate_pair(scene, cycle - 1, False, stress) if cycle >= 2 else None

    final_cls, gate3_killed = gate3_persistence(
        curr.cls,
        None if prev is None else prev.cls,
        None if prev is None else prev.zCoh,
        None if prev is None else prev.zStruct,
        cycle,
    )

    raw_trigger_px = int((curr.cls > 0).sum())

    # Gate 5: connected components + min area + morphology
    min_pixels = max(1, int(round(min_area_m2 / (PIXEL_M * PIXEL_M))))
    alerts: list[Alert] = []
    gate5_killed = 0

    for cls_value in (1, 2):
        for comp in connected_components(final_cls, cls_value):
            n = len(comp)
            if n < min_pixels:
                gate5_killed += n
                for p in comp:
                    final_cls[p] = 0
                continue

            px = np.array([p % GRID_W for p in comp])
            py = np.array([p // GRID_W for p in comp])
            min_x, max_x = int(px.min()), int(px.max())
            min_y, max_y = int(py.min()), int(py.max())

            bw = (max_x - min_x + 1) * PIXEL_M
            bh = (max_y - min_y + 1) * PIXEL_M
            diag_m = float(np.hypot(bw, bh))
            area_m2 = n * PIXEL_M * PIXEL_M
            fill_ratio = area_m2 / max(1.0, bw * bh)

            alert_class = AlertClass.SUB_CANOPY_STRUCTURE
            if cls_value == 2:
                alert_class = (
                    AlertClass.LINEAR_CORRIDOR_CUT
                    if (diag_m >= 180 and fill_ratio < 0.42)
                    else AlertClass.CANOPY_CLEARING_PAD
                )

            mean_z_struct = float(curr.zStruct[comp].mean())
            mean_z_div = float(curr.zDiv[comp].mean())
            mean_coh = _coh_of(scene, cycle, comp)
            mean_d_lhh = float(curr.dLhh[comp].mean())
            mean_d_svol = float(curr.dSvol[comp].mean())

            # Temporal coherence profile for the state machine
            prof = [
                float(np.mean([cd.COH[p] for p in comp]))
                for cd in scene.cyclesData
            ]
            prev_coh = prof[cycle - 1] if cycle >= 2 else prof[0]
            phase_state = classify_phase_state(mean_coh, prev_coh)

            if alert_class == AlertClass.SUB_CANOPY_STRUCTURE:
                raw_conf = 55 + min(
                    43,
                    mean_z_struct * 5.2
                    + mean_z_div * 4.5
                    + (8 if phase_state == PhaseState.HARDENED_RELOCK else 0),
                )
            else:
                raw_conf = 55 + min(42, abs(mean_d_svol) * 6.5 + (1 - mean_coh) * 18)
            confidence = float(round(min(99, max(58, raw_conf))))

            cxm, cym = float(px.mean()), float(py.mean())
            centroid_lat = scene.config.originLat - cym * PIXEL_M * scene.degPerMLat
            centroid_lon = scene.config.originLon + cxm * PIXEL_M * scene.degPerMLon

            alerts.append(
                Alert(
                    id="",
                    alert_class=alert_class,
                    phase_state=phase_state,
                    confidence=confidence,
                    area_m2=area_m2,
                    pixel_count=n,
                    bbox_min_x=min_x,
                    bbox_min_y=min_y,
                    bbox_max_x=max_x,
                    bbox_max_y=max_y,
                    centroid_px=(cxm, cym),
                    centroid_lat=centroid_lat,
                    centroid_lon=centroid_lon,
                    mean_z_struct=mean_z_struct,
                    mean_z_div=mean_z_div,
                    mean_coh=mean_coh,
                    mean_d_lhh=mean_d_lhh,
                    mean_d_svol=mean_d_svol,
                    pixels=comp,
                )
            )

    # Rank: sub-canopy first, then confidence (v2.6 order)
    rank = {
        AlertClass.SUB_CANOPY_STRUCTURE: 3,
        AlertClass.LINEAR_CORRIDOR_CUT: 2,
        AlertClass.CANOPY_CLEARING_PAD: 1,
    }
    alerts.sort(key=lambda a: (-rank[a.alert_class], -a.confidence))
    for i, a in enumerate(alerts):
        a.id = f"CUE-{i + 1:02d}"

    cue_px = sum(a.pixel_count for a in alerts)
    cue_efficiency = round((1 - cue_px / N_PIX) * 100, 2)

    return EngineResult(
        eval=curr,
        final_cls=final_cls,
        alerts=alerts,
        raw_trigger_px=raw_trigger_px,
        gate3_killed_px=gate3_killed,
        gate5_killed_px=gate5_killed,
        cue_efficiency=cue_efficiency,
    )


def _coh_of(scene: Scene, cycle: int, comp: list) -> float:
    """Mean raw coherence of the component at the current cycle."""
    return float(np.mean(scene.cyclesData[cycle].COH[comp]))


__all__ = [
    "PhaseState", "AlertClass", "PHI_RELOCK",
    "Alert", "EngineResult",
    "gate3_persistence", "connected_components", "classify_phase_state",
    "run_detection_engine",
]
