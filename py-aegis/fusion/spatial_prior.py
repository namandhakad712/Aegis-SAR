"""AEGIS-SAR v3.0 — Channel 3 spatial prior: Mahalanobis distance (spec 2.4).

d_M(c, e) = sqrt((x_c - x_e)^T Sigma_e^{-1} (x_c - x_e))
W_RF(c, e) = exp(-d_M^2 / 2) * I(d_M^2 <= 5.991)

Only clusters inside the 95% ellipse (d_M^2 <= 5.991) are eligible for
RF_LOCKED_PAD coupling. Pure NumPy, no I/O (spec section 0 rule 5).
"""

from __future__ import annotations

import numpy as np

CHI2_95_2DOF = 5.991


def mahalanobis_distance(
    x_c: np.ndarray, x_e: np.ndarray, sigma_e: np.ndarray
) -> float:
    """Normalized Mahalanobis proximity d_M(c, e) (spec section 2.4 item 1)."""
    diff = np.asarray(x_c, dtype=float) - np.asarray(x_e, dtype=float)
    sigma_inv = np.linalg.inv(np.asarray(sigma_e, dtype=float))
    return float(np.sqrt(max(diff @ sigma_inv @ diff, 0.0)))


def spatial_prior_weight(d_m: float) -> float:
    """W_RF = exp(-d_M^2/2) * I(d_M^2 <= 5.991) (spec section 2.4 item 2).

    The indicator hard-gates eligibility: anything outside the 95% ellipse
    gets exactly zero RF prior weight (never a partial leak).
    """
    d2 = float(d_m) ** 2
    if d2 > CHI2_95_2DOF:
        return 0.0
    return float(np.exp(-0.5 * d2))


def inside_95(d_m: float) -> bool:
    """95%-ellipse eligibility test (d_M^2 <= 5.991)."""
    return float(d_m) ** 2 <= CHI2_95_2DOF


__all__ = ["CHI2_95_2DOF", "mahalanobis_distance", "spatial_prior_weight", "inside_95"]
