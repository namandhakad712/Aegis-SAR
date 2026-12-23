"""AEGIS-SAR v3.0 — Sprint 2: multi-pass bearing triangulator + honest GDOP.

Spec reference: docs/AEGIS_SAR_V3_INTEGRATION_SPEC.md sections 2.2 and 2.3.

Channel 1B: given M >= 2 Lines of Bearing across passes, compute the
weighted least-squares emitter fix, the honest 95% covariance ellipse, the
GDOP guardrail label, and the CYGNSS L1 consistency gate.

Exact spec formulas (section 2.2):
  n_k = (-sin(alpha_k), cos(alpha_k))^T                    (bearing normal)
  w_k = 1 / sigma_{alpha,k}^2                              (angular weights)
  A = sum_k w_k n_k n_k^T
  x_hat = A^{-1} (sum_k w_k n_k n_k^T p_k)                  (WLS fix)
  Sigma_RF = s_hat^2 A^{-1}                                 (covariance)
  a95 = sqrt(5.991 lambda_1), b95 = sqrt(5.991 lambda_2)   (95% ellipse)
  CEP50 ~= 0.5887 (sqrt(lambda_1) + sqrt(lambda_2))
  theta_cross = max_{j,k} arcsin |u_j x u_k|                (GDOP)
  LOW_GDOP_SINGLE_ORBIT   theta_cross < 15 deg
  HIGH_GDOP_CROSS_ORBIT   theta_cross in [45, 90] deg
  POOR_GEOMETRY_GDOP      warning whenever theta_cross < 20 deg

Spec section 2.3 (Shiraz lesson): never naively average a CYGNSS prior
with the RF fix. Fuse by inverse-variance ONLY when the chi-square
Mahalanobis consistency gate passes (d^2_consist < 5.991); on failure emit
TWO separate hypotheses (L2_EMITTER vs L1_EMITTER), never a midpoint.

Operational tempo: STRATEGIC PATTERN-OF-LIFE / EOB (NISAR L1/L2 latency
36-72 h; CYGNSS L1 public latency ~24 h to 6 days, +/-38 deg latitude only).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
from typing import Optional

import numpy as np

from rfi.rslc_rfi_extractor import LineOfBearing

CHI2_95_2DOF = 5.991
"""chi^2_2(0.95) — 95% containment for a 2-DOF Gaussian (spec section 2.2)."""

CEP50_COEFF = 0.5887
"""Bridges normal-fit CEP50 coefficient (spec section 2.2)."""

GDOP_LOW_CROSS_DEG = 15.0
"""Below this max crossing angle: LOW_GDOP_SINGLE_ORBIT (spec section 2.2)."""

GDOP_HIGH_CROSS_MIN_DEG = 45.0
GDOP_HIGH_CROSS_MAX_DEG = 90.0
"""Cross-orbit lock band [45, 90] deg: HIGH_GDOP_CROSS_ORBIT (spec section 2.2)."""

POOR_GEOMETRY_WARN_DEG = 20.0
"""Spec section 0 rule 2: theta_cross < 20 deg must surface POOR_GEOMETRY_GDOP."""


class GdopStatus(str, Enum):
    LOW_GDOP_SINGLE_ORBIT = "LOW_GDOP_SINGLE_ORBIT"
    HIGH_GDOP_CROSS_ORBIT = "HIGH_GDOP_CROSS_ORBIT"
    AMBIGUOUS_GEOMETRY = "AMBIGUOUS_GEOMETRY"


@dataclass
class EllipseResult:
    """95% confidence ellipse of the RF fix (meters, local E-N frame)."""

    a95: float
    b95: float
    lambda1: float
    lambda2: float
    orientation_deg: float
    area_m2: float

    @property
    def axis_ratio(self) -> float:
        """a95 / b95 — elongation of the honest ellipse (>4 for the 8.1 deg cigar)."""
        return self.a95 / self.b95 if self.b95 > 0 else float("inf")


@dataclass
class CepResult:
    """Circular error probable and worst-case search radii (meters)."""

    cep50: float
    r95_max: float  # = a95 (worst-case radial 95% error)


@dataclass
class EmitterFix:
    """Weighted least-squares fix over M bearings (spec section 2.2)."""

    x_hat: np.ndarray
    """2D E-N emitter estimate, meters (local tangent frame)."""

    sigma_rf: np.ndarray
    """2x2 covariance matrix Sigma_RF."""

    ellipse: EllipseResult
    cep: CepResult
    theta_cross_deg: float
    gdop_status: GdopStatus
    residuals_deg: list[float] = field(default_factory=list)
    s_hat2: float = 0.0
    bearings: list[LineOfBearing] = field(default_factory=list)
    warnings: list[dict] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {
            "x_hat": self.x_hat.tolist(),
            "sigma_rf": self.sigma_rf.tolist(),
            "ellipse": {
                "a95": self.ellipse.a95,
                "b95": self.ellipse.b95,
                "axis_ratio": self.ellipse.axis_ratio,
                "orientation_deg": self.ellipse.orientation_deg,
                "area_m2": self.ellipse.area_m2,
            },
            "cep50": self.cep.cep50,
            "theta_cross_deg": self.theta_cross_deg,
            "gdop_status": self.gdop_status.value,
            "s_hat2": self.s_hat2,
            "residuals_deg": list(self.residuals_deg),
            "warnings": list(self.warnings),
            "tempo_label": "STRATEGIC PATTERN-OF-LIFE / EOB",
        }


@dataclass
class HypothesisResult:
    """Output of the CYGNSS consistency gate (spec section 2.3).

    Either a single fused hypothesis (gate PASSED, inverse-variance
    precision fusion) or TWO separate hypotheses (gate FAILED — never
    average across the Shiraz-consistency boundary).
    """

    fused: Optional[EmitterFix]
    l2_emitter: Optional[EmitterFix]
    l1_emitter: Optional[EmitterFix]
    d2_consist: float
    gate_passed: bool

    def to_dict(self) -> dict:
        return {
            "outcome": "FUSED" if self.fused is not None else "SEPARATE_HYPOTHESES",
            "d2_consist": self.d2_consist,
            "gate_passed": self.gate_passed,
            "fused": None if self.fused is None else self.fused.to_dict(),
            "l2_emitter": None if self.l2_emitter is None else self.l2_emitter.to_dict(),
            "l1_emitter": None if self.l1_emitter is None else self.l1_emitter.to_dict(),
        }


# ---------------------------------------------------------------------------
# Core math (kept flat and readable — spec section 0 rule 5)
# ---------------------------------------------------------------------------

def alpha_from_azimuth(azimuth_deg: float) -> float:
    """Convert a cw-from-North bearing azimuth into the bearing-line angle
    alpha used by the spec formulas.

    A LoB with azimuth a (cw from North) has direction (sin a, cos a);
    written in standard math form that is (cos alpha, sin alpha) with
    alpha = 90 deg - a. All spec section 2.2 formulas below consume alpha.
    """
    return 90.0 - (azimuth_deg % 360.0)


def bearing_normal_from_azimuth(azimuth_deg: float) -> np.ndarray:
    """n_k = (-sin(alpha), cos(alpha))^T — spec section 2.2 unit normal.

    alpha is the bearing-line angle (see alpha_from_azimuth); the returned
    normal is perpendicular to the bearing line by construction.
    """
    alpha = np.deg2rad(alpha_from_azimuth(azimuth_deg))
    return np.array([-np.sin(alpha), np.cos(alpha)])


def crossing_angle_deg(u_j: np.ndarray, u_k: np.ndarray) -> float:
    """theta(j,k) = arcsin |u_j x u_k| for 2D unit bearing vectors."""
    cross = float(u_j[0] * u_k[1] - u_j[1] * u_k[0])
    return float(np.degrees(np.arcsin(min(1.0, abs(cross)))))


def max_pairwise_crossing(bearings: list[LineOfBearing]) -> float:
    """theta_cross = max over all pairs (spec section 2.2 item 3)."""
    best = 0.0
    for j in range(len(bearings)):
        for k in range(j + 1, len(bearings)):
            best = max(best, crossing_angle_deg(bearings[j].u_k, bearings[k].u_k))
    return best


def bearing_sigma_meters(
    sigma_deg: float,
    anchor: np.ndarray,
    x_ref: np.ndarray,
) -> float:
    """Linearize the angular sigma into cross-range meters at the fix.

    sigma_cross,k = L_k * tan(sigma_alpha,k), with L_k the anchor-to-emitter
    lever arm. This is the standard first-order bearing-only linearization:
    a 1.5 deg angular error over a 20 km lever is ~524 m of cross-range
    uncertainty. The spec's weights w_k = 1/sigma_k^2 are then dimensionally
    consistent (meters) with the coordinate fix and the covariance Sigma_RF,
    reproducing the spec's expected error bands (4-8 km single-orbit,
    1.0-2.5 km cross-orbit). Clamped to a 1 m floor to avoid singular
    zero-sigma weights.
    """
    lever = max(float(np.linalg.norm(np.asarray(x_ref) - np.asarray(anchor))), 1.0)
    return max(lever * float(np.tan(np.deg2rad(sigma_deg))), 1.0)


def weighted_normal_sum(
    azimuths_deg: np.ndarray,
    sigmas_m: np.ndarray,
) -> np.ndarray:
    """A = sum_k w_k n_k n_k^T with w_k = 1/sigma_k^2 (spec section 2.2).

    ``sigmas_m`` are cross-range sigmas in METERS (see bearing_sigma_meters).
    """
    A = np.zeros((2, 2))
    for a, s in zip(azimuths_deg, sigmas_m):
        n = bearing_normal_from_azimuth(a)
        w = 1.0 / (s * s)
        A += w * np.outer(n, n)
    return A


def weighted_rhs(
    azimuths_deg: np.ndarray,
    sigmas_m: np.ndarray,
    anchors: np.ndarray,
) -> np.ndarray:
    """b = sum_k w_k n_k n_k^T p_k (spec section 2.2 WLS normal equations)."""
    b = np.zeros(2)
    for a, s, p in zip(azimuths_deg, sigmas_m, anchors):
        n = bearing_normal_from_azimuth(a)
        w = 1.0 / (s * s)
        b += w * np.outer(n, n) @ p
    return b


def solve_wls(
    azimuths_deg: np.ndarray,
    sigmas_deg: np.ndarray,
    anchors: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Solve the spec section 2.2 WLS: x_hat = A^-1 b.

    Two-pass solve (documented linearization): pass 1 weights by the raw
    angular sigmas to get a first fix; pass 2 re-weights each bearing by
    its anchor-to-fix lever arm (sigma_cross = L_k tan(sigma_alpha)) and
    re-solves, because the lever arm itself depends on the unknown fix.

    Returns ``(x_hat, A, residuals_rad)``.
    """
    # Pass 1: dimensionless angular weighting (fix is scale-free since the
    # WLS solution is invariant under a global weight scaling).
    A1 = weighted_normal_sum(azimuths_deg, np.deg2rad(sigmas_deg))
    b1 = weighted_rhs(azimuths_deg, np.deg2rad(sigmas_deg), anchors)
    x0 = np.linalg.solve(A1, b1)

    # Pass 2: lever-arm-projected cross-range weights (meters).
    sigmas_m = np.array(
        [bearing_sigma_meters(s, p, x0) for s, p in zip(sigmas_deg, anchors)]
    )
    A = weighted_normal_sum(azimuths_deg, sigmas_m)
    b = weighted_rhs(azimuths_deg, sigmas_m, anchors)
    x_hat = np.linalg.solve(A, b)

    residuals_rad = []
    for a, s, p in zip(azimuths_deg, sigmas_deg, anchors):
        n = bearing_normal_from_azimuth(a)
        off = float(n @ (x_hat - p))
        lever = max(float(np.linalg.norm(x_hat - p)), 1.0)
        residuals_rad.append(off / lever)
    return x_hat, A, np.asarray(residuals_rad)


def ellipse_from_covariance(sigma_rf: np.ndarray) -> EllipseResult:
    """Eigen-decompose Sigma_RF -> a95/b95 via chi2_2(0.95)=5.991."""
    eigvals, eigvecs = np.linalg.eigh(sigma_rf)
    lam1, lam2 = float(eigvals[-1]), float(eigvals[0])  # eigh: ascending
    if lam1 < lam2:  # defensive ordering
        lam1, lam2 = lam2, lam1
    a95 = float(np.sqrt(CHI2_95_2DOF * max(lam1, 0.0)))
    b95 = float(np.sqrt(CHI2_95_2DOF * max(lam2, 0.0)))
    orientation = float(np.degrees(np.arctan2(eigvecs[1, -1], eigvecs[0, -1])))
    area = float(np.pi * a95 * b95)
    return EllipseResult(
        a95=a95, b95=b95, lambda1=lam1, lambda2=lam2,
        orientation_deg=orientation, area_m2=area,
    )


def cep50_from_lambda(lam1: float, lam2: float) -> CepResult:
    """CEP50 = 0.5887 (sqrt(l1) + sqrt(l2)) (spec section 2.2 item 2)."""
    cep = CEP50_COEFF * (np.sqrt(max(lam1, 0.0)) + np.sqrt(max(lam2, 0.0)))
    return CepResult(cep50=float(cep), r95_max=float(np.sqrt(CHI2_95_2DOF * max(lam1, 0.0))))


def classify_gdop(theta_cross_deg: float) -> tuple[GdopStatus, list[dict]]:
    """Spec section 2.2 item 3 + section 0 rule 2 (never hide poor geometry).

    Returns the status plus any mandatory warnings:
      * theta < 20 deg -> POOR_GEOMETRY_GDOP warning (must surface in UI/API)
      * theta in [15, 45) deg -> neither band: AMBIGUOUS_GEOMETRY with warning
    """
    warnings: list[dict] = []
    if theta_cross_deg < GDOP_LOW_CROSS_DEG:
        status = GdopStatus.LOW_GDOP_SINGLE_ORBIT
    elif GDOP_HIGH_CROSS_MIN_DEG <= theta_cross_deg <= GDOP_HIGH_CROSS_MAX_DEG:
        status = GdopStatus.HIGH_GDOP_CROSS_ORBIT
    else:
        status = GdopStatus.AMBIGUOUS_GEOMETRY
        warnings.append({
            "warning": "AMBIGUOUS_GEOMETRY",
            "theta_cross_deg": theta_cross_deg,
            "impact": "crossing angle in [15, 45) deg: request complementary orbit",
        })
    if theta_cross_deg < POOR_GEOMETRY_WARN_DEG:
        warnings.append({
            "warning": "POOR_GEOMETRY_GDOP",
            "theta_cross_deg": theta_cross_deg,
            "impact": (
                "crossing angle < 20 deg: 95% covariance ellipse is elongated; "
                "expected error 4-8 km; a complementary Descending pass is required"
            ),
        })
    return status, warnings


# ---------------------------------------------------------------------------
# The triangulator
# ---------------------------------------------------------------------------

class BearingTriangulator:
    """Multi-pass bearing solver with honest GDOP ellipse (spec section 2.2).

    All KPIs are computed from the bearing geometry — nothing is faked.
    """

    def __init__(self, *, min_bearings: int = 2):
        if min_bearings < 2:
            raise ValueError("triangulation needs M >= 2 bearings (spec section 2.2)")
        self.min_bearings = min_bearings

    def solve(self, bearings: list[LineOfBearing]) -> EmitterFix:
        """Full WLS fix + covariance + GDOP guardrail over M bearings."""
        if len(bearings) < self.min_bearings:
            raise ValueError(
                f"need >= {self.min_bearings} bearings, got {len(bearings)}"
            )
        az = np.array([b.azimuth_deg for b in bearings])
        sg = np.array([b.sigma_deg for b in bearings])
        anchors = np.stack([b.p_k for b in bearings])

        x_hat, A, residuals_rad = solve_wls(az, sg, anchors)

        # s_hat^2: weighted residual scale (weighted chi-square of offsets).
        # With no redundancy (M == 2) the fix is exact; s_hat^2 = 1 keeps the
        # covariance equal to the pure angular-propagation form (spec eq.).
        if len(bearings) > 2:
            w = 1.0 / np.deg2rad(sg) ** 2
            s_hat2 = float(np.sum(w * residuals_rad**2) / (len(bearings) - 2))
            s_hat2 = max(s_hat2, 1.0)  # never artificially shrink covariance
        else:
            s_hat2 = 1.0

        sigma_rf = s_hat2 * np.linalg.inv(A)
        ellipse = ellipse_from_covariance(sigma_rf)
        cep = cep50_from_lambda(ellipse.lambda1, ellipse.lambda2)

        theta = max_pairwise_crossing(bearings)
        status, warns = classify_gdop(theta)

        return EmitterFix(
            x_hat=x_hat,
            sigma_rf=sigma_rf,
            ellipse=ellipse,
            cep=cep,
            theta_cross_deg=theta,
            gdop_status=status,
            residuals_deg=[float(np.degrees(r)) for r in residuals_rad],
            s_hat2=s_hat2,
            bearings=list(bearings),
            warnings=warns,
        )

    # -- spec section 2.3: CYGNSS consistency gate ---------------------------

    def fuse_with_prior(
        self,
        rf_fix: EmitterFix,
        prior_x: np.ndarray,
        prior_sigma: np.ndarray,
    ) -> HypothesisResult:
        """Mahalanobis-gated inverse-variance fusion with a CYGNSS L1 prior.

        d^2_consist = (x_RF - x_CYG)^T (Sigma_RF + Sigma_CYG)^-1 (x_RF - x_CYG)
        gate PASSED  (< 5.991): inverse-variance precision fusion, one hypothesis.
        gate FAILED (>= 5.991): TWO separate hypotheses — L2_EMITTER keeps the
        RF fix untouched, L1_EMITTER keeps the CYGNSS prior. Never average
        (Shiraz lesson: naive fusion degraded CEP from 3.48 km to 7.85 km).
        """
        diff = np.asarray(rf_fix.x_hat, dtype=float) - np.asarray(prior_x, dtype=float)
        total_cov = np.asarray(rf_fix.sigma_rf, dtype=float) + np.asarray(prior_sigma, dtype=float)
        d2 = float(diff @ np.linalg.solve(total_cov, diff))

        if d2 < CHI2_95_2DOF:
            # Inverse-variance precision fusion (standard Gaussian product).
            w_rf = np.linalg.inv(rf_fix.sigma_rf)
            w_pr = np.linalg.inv(np.asarray(prior_sigma, dtype=float))
            fused_cov = np.linalg.inv(w_rf + w_pr)
            fused_x = fused_cov @ (w_rf @ rf_fix.x_hat + w_pr @ np.asarray(prior_x, dtype=float))
            fused_ellipse = ellipse_from_covariance(fused_cov)
            fused = EmitterFix(
                x_hat=fused_x,
                sigma_rf=fused_cov,
                ellipse=fused_ellipse,
                cep=cep50_from_lambda(fused_ellipse.lambda1, fused_ellipse.lambda2),
                theta_cross_deg=rf_fix.theta_cross_deg,
                gdop_status=rf_fix.gdop_status,
                residuals_deg=list(rf_fix.residuals_deg),
                s_hat2=rf_fix.s_hat2,
                bearings=list(rf_fix.bearings),
                warnings=list(rf_fix.warnings),
            )
            return HypothesisResult(
                fused=fused, l2_emitter=None, l1_emitter=None,
                d2_consist=d2, gate_passed=True,
            )

        # Gate FAILED: two separate hypotheses (spec section 2.3 strict rule).
        prior_ellipse = ellipse_from_covariance(np.asarray(prior_sigma, dtype=float))
        l1_fix = EmitterFix(
            x_hat=np.asarray(prior_x, dtype=float),
            sigma_rf=np.asarray(prior_sigma, dtype=float),
            ellipse=prior_ellipse,
            cep=cep50_from_lambda(prior_ellipse.lambda1, prior_ellipse.lambda2),
            theta_cross_deg=rf_fix.theta_cross_deg,
            gdop_status=rf_fix.gdop_status,
            residuals_deg=[],
            s_hat2=0.0,
            bearings=[],
            warnings=[{
                "warning": "SEPARATE_HYPOTHESIS",
                "d2_consist": d2,
                "impact": (
                    "CYGNSS L1 prior fails the chi^2 consistency gate against the "
                    "RF fix; two physically distinct transmitters hypothesized"
                ),
            }],
        )
        return HypothesisResult(
            fused=None, l2_emitter=rf_fix, l1_emitter=l1_fix,
            d2_consist=d2, gate_passed=False,
        )


__all__ = [
    "CHI2_95_2DOF",
    "CEP50_COEFF",
    "GDOP_LOW_CROSS_DEG",
    "GDOP_HIGH_CROSS_MIN_DEG",
    "GDOP_HIGH_CROSS_MAX_DEG",
    "POOR_GEOMETRY_WARN_DEG",
    "GdopStatus",
    "EllipseResult",
    "CepResult",
    "EmitterFix",
    "HypothesisResult",
    "BearingTriangulator",
    "bearing_normal_from_azimuth",
    "alpha_from_azimuth",
    "crossing_angle_deg",
    "max_pairwise_crossing",
    "weighted_normal_sum",
    "weighted_rhs",
    "solve_wls",
    "ellipse_from_covariance",
    "cep50_from_lambda",
    "classify_gdop",
]
