"""AEGIS-SAR v3.0 — Channel 3 Bayesian RF-to-20m-Pad joint scorer (spec 2.4).

S_FOPEN = clip((0.45 Z_struct + 0.35 Z_div + 0.20 Phi_relock) / 5.0, 0, 1)
Phi_relock: 2.0 HARDENED_RELOCK, 1.2 ACTIVE_EARTHWORK, 0.8 PERSISTENT_ANOMALY
P_joint  = 1 - (1 - 0.85 S_FOPEN)(1 - 0.75 W_RF Q_GDOP)
Q_GDOP:  1.0 HIGH_GDOP_CROSS_ORBIT, 0.65 LOW_GDOP_SINGLE_ORBIT
Compression = pi a95 b95 / pad area

Operational tempo: STRATEGIC PATTERN-OF-LIFE / EOB (NISAR latency 36-72 h).
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum

import numpy as np

from core.gates import PHI_RELOCK, PhaseState
from fusion.spatial_prior import CHI2_95_2DOF, mahalanobis_distance, spatial_prior_weight
from rfi.bearing_triangulator import GdopStatus

W_STRUCT, W_DIV, W_RELOCK = 0.45, 0.35, 0.20
S_FOPEN_DENOM = 5.0
P_SENS_FOPEN = 0.85
P_SENS_RF = 0.75
Q_GDOP_CROSS_ORBIT = 1.0
Q_GDOP_SINGLE_ORBIT = 0.65


class CouplingLabel(str, Enum):
    RF_LOCKED_PAD = "RF_LOCKED_PAD"
    UNCOUPLED_FOPEN_ONLY = "UNCOUPLED_FOPEN_ONLY"
    RF_ELLIPSE_ONLY = "RF_ELLIPSE_ONLY"


@dataclass
class ClusterEvidence:
    """One surviving v2.6 FOPEN cluster (Gates 1-5 passed)."""
    cluster_id: str
    x_c: np.ndarray          # 2D E-N position (m)
    z_struct: float
    z_div: float
    area_m2: float
    phase_state: PhaseState


@dataclass
class EllipsePrior:
    """One RF error ellipse from the bearing triangulator."""
    x_e: np.ndarray
    sigma_e: np.ndarray
    a95: float
    b95: float
    gdop_status: GdopStatus


@dataclass
class JointScore:
    cluster_id: str
    label: CouplingLabel
    d_m: float
    w_rf: float
    s_fopen: float
    p_joint: float
    q_gdop: float
    compression_ratio: float
    phase_state: PhaseState


def q_gdop_of(status: GdopStatus) -> float:
    return Q_GDOP_CROSS_ORBIT if status is GdopStatus.HIGH_GDOP_CROSS_ORBIT else Q_GDOP_SINGLE_ORBIT


def s_fopen_of(z_struct: float, z_div: float, phase: PhaseState) -> float:
    """Active structural evidence score (spec section 2.4 item 3)."""
    phi = PHI_RELOCK[phase]
    raw = (W_STRUCT * z_struct + W_DIV * z_div + W_RELOCK * phi) / S_FOPEN_DENOM
    return float(np.clip(raw, 0.0, 1.0))


def p_joint_of(s_fopen: float, w_rf: float, q_gdop: float) -> float:
    """Joint RF-to-Pad posterior (spec section 2.4 item 4)."""
    return float(1.0 - (1.0 - P_SENS_FOPEN * s_fopen) * (1.0 - P_SENS_RF * w_rf * q_gdop))


def compression_ratio_of(a95: float, b95: float, pad_area_m2: float) -> float:
    """Pinpoint compression (spec section 2.4 item 5): ellipse area / pad area."""
    if pad_area_m2 <= 0:
        raise ValueError("pad area must be positive")
    return float(np.pi * a95 * b95 / pad_area_m2)


def score_cluster(cluster: ClusterEvidence, ellipse: EllipsePrior) -> JointScore:
    """Full section 2.4 coupling evaluation of one cluster vs one ellipse."""
    d_m = mahalanobis_distance(cluster.x_c, ellipse.x_e, ellipse.sigma_e)
    w_rf = spatial_prior_weight(d_m)
    s_fopen = s_fopen_of(cluster.z_struct, cluster.z_div, cluster.phase_state)
    q_gdop = q_gdop_of(ellipse.gdop_status)
    p_joint = p_joint_of(s_fopen, w_rf, q_gdop)
    comp = compression_ratio_of(ellipse.a95, ellipse.b95, cluster.area_m2)

    if w_rf > 0.0 and p_joint >= P_SENS_RF * q_gdop * w_rf and p_joint > 0.5:
        # Eligible (inside 95% ellipse) and the RF channel carries the
        # coupling: RF_LOCKED_PAD.
        label = CouplingLabel.RF_LOCKED_PAD
    else:
        # Outside the ellipse (W_RF = 0) or below the coupling bar: the
        # cluster stands on its FOPEN evidence alone.
        label = CouplingLabel.UNCOUPLED_FOPEN_ONLY

    return JointScore(
        cluster_id=cluster.cluster_id,
        label=label,
        d_m=d_m,
        w_rf=w_rf,
        s_fopen=s_fopen,
        p_joint=p_joint,
        q_gdop=q_gdop,
        compression_ratio=comp,
        phase_state=cluster.phase_state,
    )


def score_all(clusters: list, ellipse: EllipsePrior) -> list:
    """Score every cluster against the ellipse (ranked by P_joint desc)."""
    scores = [score_cluster(c, ellipse) for c in clusters]
    scores.sort(key=lambda s: -s.p_joint)
    return scores


__all__ = [
    "W_STRUCT", "W_DIV", "W_RELOCK", "S_FOPEN_DENOM", "P_SENS_FOPEN", "P_SENS_RF",
    "Q_GDOP_CROSS_ORBIT", "Q_GDOP_SINGLE_ORBIT",
    "CouplingLabel", "ClusterEvidence", "EllipsePrior", "JointScore",
    "q_gdop_of", "s_fopen_of", "p_joint_of", "compression_ratio_of",
    "score_cluster", "score_all",
]
