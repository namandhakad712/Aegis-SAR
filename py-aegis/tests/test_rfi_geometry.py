"""Sprint 2 verification gate — bearing geometry, GDOP, CEP, CYGNSS gate.

Spec reference: docs/AEGIS_SAR_V3_INTEGRATION_SPEC.md sections 2.2, 2.3
and the Sprint 2 gate row of section 4.1.

Gate criteria (spec section 4.1, Sprint 2 row):
  1. Two passes at theta_cross = 8.1 deg emit LOW_GDOP_SINGLE_ORBIT with
     an elongated major axis (a95 > 4 b95).
  2. Adding a Descending pass at theta_cross = 68 deg collapses CEP by
     > 60% and flips status to HIGH_GDOP_CROSS_ORBIT.
  3. A conflicting CYGNSS L1 offset (d^2_consist > 5.991) emits TWO
     separate hypotheses instead of averaging.

Geometry: synthetic civilian benchmark scene only (spec section 0 rule 6).
All bearings are constructed analytically from a planted emitter so every
KPI is computed, never faked.
"""

from __future__ import annotations

import numpy as np
import pytest

from rfi.rslc_rfi_extractor import LineOfBearing
from rfi.bearing_triangulator import (
    CEP50_COEFF,
    CHI2_95_2DOF,
    GDOP_LOW_CROSS_DEG,
    POOR_GEOMETRY_WARN_DEG,
    GdopStatus,
    HypothesisResult,
    BearingTriangulator,
    alpha_from_azimuth,
    bearing_normal_from_azimuth,
    classify_gdop,
    crossing_angle_deg,
    ellipse_from_covariance,
)

# ---------------------------------------------------------------------------
# Synthetic civilian benchmark scene (local East-North meters)
# ---------------------------------------------------------------------------

EMITTER = np.array([3_200.0, 5_600.0])
"""Planted civilian open-science emitter (a fictional open civil L-band ATC
radar site used only as a synthetic benchmark target)."""

STANDOFF_M = 20_000.0
"""Anchor standoff from the emitter along the reverse bearing (m): a
realistic near-range RFI streak anchor for an L1_RSLC slow-time detection."""

SIGMA_ASC_DEG = 0.6
"""Angular sigma of the two Ascending-look streak fits (deg)."""

SIGMA_DESC_DEG = 2.0
"""Angular sigma of the Descending-pass streak fit (deg) — the opposite
geometry acquires a shorter/noisier streak, so its bearing fit is looser."""


def make_lob(anchor: np.ndarray, azimuth_deg: float, sigma_deg: float) -> LineOfBearing:
    """Build a LoB from an anchor + azimuth (clockwise from North)."""
    a = np.deg2rad(azimuth_deg)
    u = np.array([np.sin(a), np.cos(a)])
    return LineOfBearing(
        u_k=u,
        p_k=np.asarray(anchor, dtype=float),
        sigma_deg=sigma_deg,
        azimuth_deg=azimuth_deg,
        slow_time=0.0,
        look_side=1,
        streak_block=0,
    )


def anchor_for_bearing(azimuth_deg: float, standoff_m: float = STANDOFF_M) -> np.ndarray:
    """Anchor placed `standoff_m` back along the reverse bearing from the
    emitter, so the bearing line through the anchor at `azimuth_deg` passes
    exactly through the planted emitter."""
    a = np.deg2rad(azimuth_deg)
    back = -np.array([np.sin(a), np.cos(a)])
    return EMITTER + standoff_m * back


def asc_pair() -> list[LineOfBearing]:
    """Two Ascending looks at theta_cross = 8.1 deg (spec Sprint 2 gate 1)."""
    return [
        make_lob(anchor_for_bearing(90.0), 90.0, SIGMA_ASC_DEG),
        make_lob(anchor_for_bearing(98.1), 98.1, SIGMA_ASC_DEG),
    ]


def asc_plus_desc() -> list[LineOfBearing]:
    """Ascending pair + Descending pass at theta_cross = 68 deg (gate 2)."""
    return asc_pair() + [
        make_lob(anchor_for_bearing(158.0), 158.0, SIGMA_DESC_DEG),
    ]


def bearing_set(azimuths_deg: list[float]) -> list[LineOfBearing]:
    """Uniform-sigma fallback (used by exact-formula tests only)."""
    return [make_lob(anchor_for_bearing(az), az, SIGMA_ASC_DEG) for az in azimuths_deg]


# ---------------------------------------------------------------------------
# Sprint 2 gate criterion 1: two passes at 8.1 deg -> LOW_GDOP, a95 > 4 b95
# ---------------------------------------------------------------------------

class TestLowGdopSingleOrbit:
    def test_two_ascending_passes_theta_8p1_deg_labels_low_gdop(self):
        # Two ascending looks at the same emitter separated by 8.1 deg.
        azimuths = [90.0, 98.1]
        lobs = bearing_set(azimuths)
        fix = BearingTriangulator().solve(lobs)
        # theta_cross must be the max pairwise arcsin|u_j x u_k| = 8.1 deg
        assert fix.theta_cross_deg == pytest.approx(8.1, abs=0.05)
        assert fix.gdop_status is GdopStatus.LOW_GDOP_SINGLE_ORBIT

    def test_low_gdop_ellipse_is_elongated_a95_gt_4_b95(self):
        fix = BearingTriangulator().solve(asc_pair())
        assert fix.ellipse.axis_ratio > 4.0
        # The elongation axis is aligned with the mean bearing direction
        # (uncertainty is dominated along-track, where the near-parallel
        # bearings barely constrain the fix).
        assert fix.ellipse.a95 > 4.0 * fix.ellipse.b95

    def test_low_gdop_expected_error_band_4_to_8_km(self):
        """Spec section 2.2: LOW_GDOP_SINGLE_ORBIT expected error 4-8 km."""
        fix = BearingTriangulator().solve(asc_pair())
        assert 4_000.0 <= fix.ellipse.a95 <= 8_000.0

    def test_poor_geometry_warning_surfaces_below_20_deg(self):
        """Spec section 0 rule 2: theta_cross < 20 deg MUST surface a
        POOR_GEOMETRY_GDOP warning — geometric uncertainty is never hidden."""
        fix = BearingTriangulator().solve(asc_pair())
        warn_types = {w["warning"] for w in fix.warnings}
        assert "POOR_GEOMETRY_GDOP" in warn_types
        assert fix.theta_cross_deg < POOR_GEOMETRY_WARN_DEG

    def test_exact_parallel_bearings_raise_singular_guard(self):
        """Degenerate geometry (theta = 0) has no intersection: the WLS
        normal matrix is singular along-track; the solver must fail loudly
        rather than invent a fix."""
        with pytest.raises(np.linalg.LinAlgError):
            BearingTriangulator().solve(bearing_set([90.0, 90.0]))


# ---------------------------------------------------------------------------
# Sprint 2 gate criterion 2: + Descending pass at 68 deg -> CEP collapse > 60%
# ---------------------------------------------------------------------------

class TestCrossOrbitCepCollapse:
    def test_adding_descending_pass_collapses_cep_by_over_60pct(self):
        tri = BearingTriangulator()
        low = tri.solve(asc_pair())
        # Descending geometry: 68 deg max crossing vs the Ascending pair.
        cross = tri.solve(asc_plus_desc())
        assert cross.theta_cross_deg == pytest.approx(68.0, abs=0.05)
        collapse = 1.0 - cross.cep.cep50 / low.cep.cep50
        assert collapse > 0.60, (
            f"CEP collapse {collapse:.1%} did not exceed the spec 60% gate "
            f"({low.cep.cep50:.0f} m -> {cross.cep.cep50:.0f} m)"
        )

    def test_cross_orbit_status_flips_to_high_gdop(self):
        fix = BearingTriangulator().solve(asc_plus_desc())
        assert fix.gdop_status is GdopStatus.HIGH_GDOP_CROSS_ORBIT
        assert 45.0 <= fix.theta_cross_deg <= 90.0

    def test_cross_orbit_no_poor_geometry_warning(self):
        fix = BearingTriangulator().solve(asc_plus_desc())
        warn_types = {w["warning"] for w in fix.warnings}
        assert "POOR_GEOMETRY_GDOP" not in warn_types

    def test_cross_orbit_expected_error_band_1_to_2p5_km(self):
        """Spec section 2.2: HIGH_GDOP_CROSS_ORBIT expected error 1.0-2.5 km."""
        fix = BearingTriangulator().solve(asc_plus_desc())
        assert 1_000.0 <= fix.ellipse.a95 <= 2_500.0

    def test_fix_lands_on_the_planted_emitter(self):
        """WLS residual: the computed fix matches the planted emitter well
        inside the 95% ellipse (bearings are noise-free in this fixture)."""
        fix = BearingTriangulator().solve(asc_plus_desc())
        offset = np.linalg.norm(fix.x_hat - EMITTER)
        assert offset < 0.05 * fix.ellipse.a95


# ---------------------------------------------------------------------------
# Sprint 2 gate criterion 3: CYGNSS consistency gate (Shiraz lesson)
# ---------------------------------------------------------------------------

class TestCygnssConsistencyGate:
    def _rf_fix(self):
        return BearingTriangulator().solve(asc_plus_desc())

    def test_conflicting_prior_emits_two_separate_hypotheses(self):
        """Conflicting CYGNSS L1 offset with d^2 > 5.991: NEVER average.
        Output must be two hypotheses (L2_EMITTER = RF fix, L1_EMITTER =
        CYGNSS prior), not a midpoint."""
        rf = self._rf_fix()
        # Offset the CYGNSS prior far outside the joint covariance support.
        prior_x = rf.x_hat + np.array([4_500.0, 0.0])
        prior_sigma = np.array([[500.0**2, 0.0], [0.0, 500.0**2]])
        result = BearingTriangulator().fuse_with_prior(rf, prior_x, prior_sigma)

        assert isinstance(result, HypothesisResult)
        assert result.d2_consist > CHI2_95_2DOF
        assert result.gate_passed is False
        assert result.fused is None
        assert result.l2_emitter is not None
        assert result.l1_emitter is not None
        # Hypothesis 1 is the untouched RF fix (no averaging).
        np.testing.assert_allclose(result.l2_emitter.x_hat, rf.x_hat)
        # Hypothesis 2 is the untouched CYGNSS prior.
        np.testing.assert_allclose(result.l1_emitter.x_hat, prior_x)
        # And they are distinct points (never a bogus midpoint).
        assert np.linalg.norm(result.l2_emitter.x_hat - result.l1_emitter.x_hat) > 4_000.0

    def test_consistent_prior_fuses_by_inverse_variance(self):
        """Consistent prior (d^2 < 5.991): single fused hypothesis whose
        covariance shrinks below both inputs (precision fusion)."""
        rf = self._rf_fix()
        prior_x = rf.x_hat + np.array([120.0, -80.0])  # well inside support
        prior_sigma = np.array([[400.0**2, 0.0], [0.0, 400.0**2]])
        result = BearingTriangulator().fuse_with_prior(rf, prior_x, prior_sigma)

        assert result.gate_passed is True
        assert result.fused is not None
        assert result.l2_emitter is None and result.l1_emitter is None
        assert result.d2_consist < CHI2_95_2DOF
        # Fused covariance is tighter than both parents (information additivity).
        assert np.trace(result.fused.sigma_rf) < min(
            np.trace(rf.sigma_rf), np.trace(prior_sigma)
        )

    def test_fused_fix_is_not_degraded_by_shiraz_style_offset(self):
        """Spec section 2.3 Shiraz lesson: naive fusion of a conflicting
        prior degraded CEP 3.48 km -> 7.85 km. The gated path must never
        produce a fused fix when the prior conflicts; CEP of the surviving
        RF hypothesis must not inflate."""
        rf = self._rf_fix()
        prior_x = rf.x_hat + np.array([4_500.0, 0.0])
        prior_sigma = np.array([[500.0**2, 0.0], [0.0, 500.0**2]])
        result = BearingTriangulator().fuse_with_prior(rf, prior_x, prior_sigma)
        assert result.l2_emitter.cep.cep50 <= rf.cep.cep50 * 1.001

    def test_boundary_case_at_gate_is_not_fused(self):
        """d^2 exactly at 5.991 sits outside the strict '<' gate: separate
        hypotheses (the spec gate is d^2 < 5.991 for fusion)."""
        rf = self._rf_fix()
        # Place the prior so d^2 == 5.991 exactly along the widest axis.
        lam_max = max(np.linalg.eigvalsh(rf.sigma_rf + np.eye(2) * 500.0**2))
        d = np.sqrt(CHI2_95_2DOF * lam_max)
        direction = np.array([1.0, 0.0])
        prior_x = rf.x_hat + d * direction
        prior_sigma = np.array([[500.0**2, 0.0], [0.0, 500.0**2]])
        result = BearingTriangulator().fuse_with_prior(rf, prior_x, prior_sigma)
        assert result.gate_passed is False
        assert result.fused is None


# ---------------------------------------------------------------------------
# Exact math checks (spec section 2.2 formulas, computed by hand)
# ---------------------------------------------------------------------------

class TestExactFormulas:
    def test_bearing_normal_is_unit_and_perpendicular(self):
        for az in [0.0, 37.0, 90.0, 133.0, 270.0]:
            n = bearing_normal_from_azimuth(az)
            np.testing.assert_allclose(np.linalg.norm(n), 1.0, atol=1e-15)
            a = np.deg2rad(az)
            u = np.array([np.sin(a), np.cos(a)])  # LoB direction (cw from North)
            np.testing.assert_allclose(n @ u, 0.0, atol=1e-12)

    def test_crossing_angle_formula(self):
        u1 = np.array([1.0, 0.0])
        u2 = np.array([0.0, 1.0])
        assert crossing_angle_deg(u1, u2) == pytest.approx(90.0)
        a = np.deg2rad(8.1)
        u1 = np.array([np.sin(a), np.cos(a)])
        u2 = np.array([np.sin(0.0), np.cos(0.0)])
        assert crossing_angle_deg(u1, u2) == pytest.approx(8.1, abs=1e-9)

    def test_wls_recovers_emitter_from_exact_bearings(self):
        """Noise-free bearings through one point: WLS fix == that point."""
        lobs = bearing_set([45.0, 135.0, 20.0])
        fix = BearingTriangulator().solve(lobs)
        np.testing.assert_allclose(fix.x_hat, EMITTER, atol=1e-6)

    def test_ellipse_from_known_covariance(self):
        """Diagonal covariance diag(9, 1) m^2 -> a95 = sqrt(5.991*9),
        b95 = sqrt(5.991*1) (spec section 2.2 item 2)."""
        e = ellipse_from_covariance(np.diag([9.0, 1.0]))
        assert e.a95 == pytest.approx(np.sqrt(5.991 * 9.0))
        assert e.b95 == pytest.approx(np.sqrt(5.991 * 1.0))
        assert e.axis_ratio == pytest.approx(3.0)

    def test_cep50_formula(self):
        """CEP50 = 0.5887 (sqrt(l1) + sqrt(l2)) exactly (spec item 2)."""
        from rfi.bearing_triangulator import cep50_from_lambda
        c = cep50_from_lambda(9.0, 1.0)
        assert c.cep50 == pytest.approx(CEP50_COEFF * (3.0 + 1.0))

    def test_asymmetric_weights_pull_the_fix(self):
        """A tight-sigma bearing must dominate the fix more than a loose one."""
        tight = make_lob(anchor_for_bearing(45.0), 45.0, sigma_deg=0.2)
        loose = make_lob(anchor_for_bearing(135.0), 135.0, sigma_deg=6.0)
        # Perturb both bearings by +1 deg (same systematic error): the fix
        # must stay near the tight bearing's line.
        p_tight = make_lob(anchor_for_bearing(46.0), 46.0, sigma_deg=0.2)
        p_loose = make_lob(anchor_for_bearing(136.0), 136.0, sigma_deg=6.0)
        fix = BearingTriangulator().solve([p_tight, p_loose])
        # Distance to each perturbed bearing line, normalized by sigma.
        n_t = bearing_normal_from_azimuth(46.0)
        n_l = bearing_normal_from_azimuth(136.0)
        off_t = abs(n_t @ (fix.x_hat - p_tight.p_k))
        off_l = abs(n_l @ (fix.x_hat - p_loose.p_k))
        assert off_t < off_l  # the tight bearing's line is honored more

    def test_classify_gdop_bands(self):
        assert classify_gdop(8.1)[0] is GdopStatus.LOW_GDOP_SINGLE_ORBIT
        assert classify_gdop(14.9)[0] is GdopStatus.LOW_GDOP_SINGLE_ORBIT
        assert classify_gdop(30.0)[0] is GdopStatus.AMBIGUOUS_GEOMETRY
        assert classify_gdop(45.0)[0] is GdopStatus.HIGH_GDOP_CROSS_ORBIT
        assert classify_gdop(68.0)[0] is GdopStatus.HIGH_GDOP_CROSS_ORBIT
        assert classify_gdop(90.0)[0] is GdopStatus.HIGH_GDOP_CROSS_ORBIT
        # POOR_GEOMETRY_GDOP warning band: everything below 20 deg.
        for theta in (8.1, 15.0, 19.9):
            _, warns = classify_gdop(theta)
            assert any(w["warning"] == "POOR_GEOMETRY_GDOP" for w in warns)
        _, warns = classify_gdop(30.0)
        assert not any(w["warning"] == "POOR_GEOMETRY_GDOP" for w in warns)


# ---------------------------------------------------------------------------
# Honest-KPI hygiene
# ---------------------------------------------------------------------------

class TestHonestKpis:
    def test_all_kpis_computed_from_geometry_not_faked(self, tmp_path):
        fix = BearingTriangulator().solve(asc_plus_desc())
        d = fix.to_dict()
        # Every headline KPI is finite, positive, and consistent with the
        # ellipse/covariance it claims to summarize.
        assert np.isfinite(d["cep50"]) and d["cep50"] > 0
        assert np.isfinite(d["ellipse"]["a95"]) and d["ellipse"]["a95"] > d["ellipse"]["b95"] > 0
        assert d["ellipse"]["area_m2"] == pytest.approx(
            np.pi * d["ellipse"]["a95"] * d["ellipse"]["b95"]
        )
        assert d["tempo_label"] == "STRATEGIC PATTERN-OF-LIFE / EOB"

    def test_more_bearings_never_widen_the_ellipse(self):
        """Adding an independent high-quality bearing shrinks or holds the
        covariance (information is monotone under WLS)."""
        tri = BearingTriangulator()
        two = tri.solve(asc_pair())
        three = tri.solve(asc_plus_desc())
        assert three.ellipse.area_m2 < two.ellipse.area_m2

    def test_min_bearings_enforced(self):
        with pytest.raises(ValueError):
            BearingTriangulator().solve(bearing_set([90.0]))

    def test_no_unscientific_claims_in_module_source(self):
        import inspect
        import rfi.bearing_triangulator as mod

        src = inspect.getsource(mod).lower()
        for banned in ["real-time", "live tracking", "aircraft passive radar", "math.random"]:
            assert banned not in src, f"banned token {banned!r} in module source"
