"""Sprint 1 verification gate — schema-safe RFI extractor (spec section 4.1).

Mock HDF5 fixtures replicate the ``NISAR_L1_PR_RSLC`` tree (and an ISRO
S-SAR co-pass layer) under ``tmp_path``. All scenes are synthetic civilian
fixtures (spec section 0 rule 6): no real military coordinates.

Gate criteria (spec section 4.1, Sprint 1 row):
  1. Missing optional keys degrade gracefully with a structured warning.
  2. An injected L-band azimuth RFI spike at block k triggers
     rfiLikelihood > tau_rfi.
  3. The S-SAR dead-range zero-stripe is NOT misclassified as S-band RFI.

All fixtures use seeded PRNGs (numpy default_rng with fixed seeds) — no
unseeded randomness anywhere (spec section 0 rule 1).
"""

from __future__ import annotations

import numpy as np
import pytest
import h5py

from rfi.rslc_rfi_extractor import (
    GPS_L2_JAMMER_CANDIDATE,
    L_BAND_EW_RADAR,
    S_BAND_ACQ_RADAR,
    WIDEBAND_EW_COMPLEX,
    ExtractionReport,
    LineOfBearing,
    RslcRfiExtractor,
    SchemaError,
    attribute_band,
    zero_doppler_ground_projection,
    SCHEMA_CANDIDATES,
    schema_resolve,
)

RNG_SEED = 20261223
L1_PATH = "/science/LSAR/RSLC/metadata"


# ---------------------------------------------------------------------------
# Synthetic ephemeris: circular orbit over a spherical earth (fixture only)
# ---------------------------------------------------------------------------

def circular_orbit(n_states: int, radius_m: float = 6_950_000.0, omega: float = 0.001):
    """Seeded circular-orbit state vectors in ECEF (test geometry only).

    Position r(t) = R * [cos(wt), sin(wt), 0.05*sin(2wt)], analytic velocity
    v(t) = R * w * [-sin(wt), cos(wt), 0.1*cos(2wt)]. Not a real satellite —
    a deterministic synthetic state for zero-Doppler unit tests.
    """
    t = np.linspace(0.0, 60.0, n_states)
    pos = np.stack(
        [
            radius_m * np.cos(omega * t),
            radius_m * np.sin(omega * t),
            0.05 * radius_m * np.sin(2 * omega * t),
        ],
        axis=1,
    )
    vel = np.stack(
        [
            -radius_m * omega * np.sin(omega * t),
            radius_m * omega * np.cos(omega * t),
            0.1 * radius_m * omega * np.cos(2 * omega * t),
        ],
        axis=1,
    )
    return t, pos, vel


# ---------------------------------------------------------------------------
# Mock HDF5 fixture builders
# ---------------------------------------------------------------------------

def build_rslc_fixture(
    path,
    *,
    n_blocks: int = 64,
    rfi_likelihood=None,
    include_tone_rank: bool = True,
    include_cross_pol: bool = False,
    include_center_freq: bool = True,
    center_frequency_hz: float = 1.2575e9,
    include_ssar: bool = False,
    ssar_profile=None,
    include_ssar_dead_mask: bool = True,
    ssar_dead_mask=None,
    slow_time=None,
):
    """Write a synthetic NISAR_L1_PR_RSLC-shaped HDF5 product.

    Uses the canonical spec paths (section 2.1 item 1); tests exercise the
    resolver's fallbacks by writing variant layouts separately.
    """
    rng = np.random.default_rng(RNG_SEED)
    if rfi_likelihood is None:
        # Clean product: low uniform RFI likelihood well below tau_rfi.
        rfi_likelihood = rng.uniform(0.0, 0.01, size=n_blocks)
    if slow_time is None:
        slow_time = np.arange(n_blocks, dtype=float) * 0.5

    with h5py.File(path, "w") as hf:
        cal = f"{L1_PATH}/calibrationInformation/frequencyA"
        hf.create_dataset(f"{cal}/rfiLikelihood", data=rfi_likelihood)
        if include_tone_rank:
            hf.create_dataset(f"{cal}/rfiToneRank", data=np.full(n_blocks, 2.0))
        if include_cross_pol:
            hf.create_dataset(f"{cal}/HV/rfiLikelihood", data=rfi_likelihood * 0.5)
        geo = f"{L1_PATH}/geolocationInformation/frequencyA"
        hf.create_dataset(f"{geo}/zeroDopplerTime", data=slow_time)
        t, pos, vel = circular_orbit(16)
        orbit = f"{L1_PATH}/orbitInformation"
        hf.create_dataset(f"{orbit}/position", data=pos)
        hf.create_dataset(f"{orbit}/velocity", data=vel)
        if include_center_freq:
            inst = f"{L1_PATH}/instrumentInformation"
            hf.create_dataset(f"{inst}/centerFrequency", data=np.array([center_frequency_hz]))
        if include_ssar:
            sf = "/science/SSAR/RSLC/metadata/rfiInformation/frequencyA"
            hf.create_dataset(f"{sf}/azimuthBandPowerProfile", data=ssar_profile)
            if include_ssar_dead_mask and ssar_dead_mask is not None:
                hf.create_dataset(f"{sf}/deadRangeMask", data=ssar_dead_mask)
    return path


@pytest.fixture
def clean_rslc(tmp_path):
    return build_rslc_fixture(tmp_path / "NISAR_L1_PR_RSLC_clean.h5")


@pytest.fixture
def spiked_rslc(tmp_path):
    """L-band azimuth RFI spike injected at block k=17 (slow-time profile)."""
    rng = np.random.default_rng(RNG_SEED)
    n_blocks = 64
    likelihood = rng.uniform(0.0, 0.01, size=n_blocks)
    k = 17
    likelihood[k] = 0.42  # persistent narrowband jammer: high tone-rank power
    likelihood[k + 1] = 0.11  # streak bleeding into the neighboring block
    return build_rslc_fixture(
        tmp_path / "NISAR_L1_PR_RSLC_rfi.h5", rfi_likelihood=likelihood
    ), k


# ---------------------------------------------------------------------------
# Gate 1 criterion: missing optional keys -> graceful degradation + warning
# ---------------------------------------------------------------------------

class TestMissingOptionalKeysGracefulDegradation:
    def test_missing_optional_datasets_produce_structured_warnings(self, tmp_path):
        path = build_rslc_fixture(
            tmp_path / "sparse.h5",
            include_tone_rank=False,
            include_center_freq=False,
        )
        report = RslcRfiExtractor().extract(str(path))

        assert isinstance(report, ExtractionReport)
        warn_keys = {w.key for w in report.warnings}
        assert "rfiToneRank" in warn_keys
        assert "centerFrequency" in warn_keys
        # Every warning is structured: key, tried paths, impact statement.
        for w in report.warnings:
            d = w.to_dict()
            assert d["warning"] == "SCHEMA_OPTIONAL_MISSING"
            assert d["key"]
            assert len(d["tried"]) >= 1
            assert d["impact"]

    def test_extraction_still_completes_with_defaults(self, tmp_path):
        path = build_rslc_fixture(tmp_path / "sparse2.h5", include_tone_rank=False)
        report = RslcRfiExtractor().extract(str(path))
        # Required arrays still resolved: block statistics present.
        assert report.n_slow_time_blocks == 64
        assert report.background_median is not None
        assert report.mad_sigma is not None
        # Clean scene: no flagged blocks.
        assert report.rfi_streak_count == 0
        assert report.flagged_blocks == []
        assert report.lob_records == []

    def test_missing_required_rfi_likelihood_raises_loud_structured_error(self, tmp_path):
        with h5py.File(tmp_path / "broken.h5", "w") as hf:
            orbit = f"{L1_PATH}/orbitInformation"
            _, pos, vel = circular_orbit(16)
            hf.create_dataset(f"{orbit}/position", data=pos)
            hf.create_dataset(f"{orbit}/velocity", data=vel)
            geo = f"{L1_PATH}/geolocationInformation/frequencyA"
            hf.create_dataset(f"{geo}/zeroDopplerTime", data=np.arange(64) * 0.5)
        with pytest.raises(SchemaError) as excinfo:
            RslcRfiExtractor().extract(str(tmp_path / "broken.h5"))
        err = excinfo.value
        assert err.key == "rfiLikelihood"
        assert err.tried == list(SCHEMA_CANDIDATES["rfiLikelihood"]["paths"])
        assert err.to_dict()["error"] == "SCHEMA_ERROR"

    def test_resolver_falls_back_to_alternate_layout(self, tmp_path):
        """Older L1 layout (rfiInformation/) must still resolve (spec rule 4)."""
        path = tmp_path / "legacy_layout.h5"
        rfi = np.zeros(32)
        rfi[5] = 0.5
        with h5py.File(path, "w") as hf:
            alt = f"{L1_PATH}/rfiInformation/frequencyA"
            hf.create_dataset(f"{alt}/rfiLikelihood", data=rfi)
            hf.create_dataset(f"{alt}/zeroDopplerTime", data=np.arange(32) * 0.5)
            orbit = f"{L1_PATH}/orbitInformation"
            _, pos, vel = circular_orbit(8)
            hf.create_dataset(f"{orbit}/position", data=pos)
            hf.create_dataset(f"{orbit}/velocity", data=vel)
        report = RslcRfiExtractor().extract(str(path))
        assert report.rfi_streak_count == 1
        assert report.flagged_blocks == [5]


# ---------------------------------------------------------------------------
# Gate 2 criterion: injected L-band azimuth RFI spike at block k
# ---------------------------------------------------------------------------

class TestLBandAzimuthRfiSpike:
    def test_spike_at_block_k_exceeds_tau_rfi(self, spiked_rslc):
        path, k = spiked_rslc
        report = RslcRfiExtractor().extract(str(path))
        # rfiLikelihood[k] = 0.42 > tau_rfi = 0.05 AND > median + 4*MAD*1.4826
        assert report.tau_rfi == 0.05
        assert k in report.flagged_blocks
        assert report.rfi_streak_count >= 1
        # Audit statistics are computed from the actual array.
        assert report.threshold_statistic > report.background_median
        assert 0.0 < report.mad_sigma

    def test_clean_product_flags_nothing(self, clean_rslc):
        report = RslcRfiExtractor().extract(str(clean_rslc))
        assert report.flagged_blocks == []
        assert report.rfi_streak_count == 0

    def test_flagged_block_produces_a_bearing_record(self, spiked_rslc):
        path, k = spiked_rslc
        report = RslcRfiExtractor().extract(str(path))
        assert len(report.lob_records) >= 1
        lob = report.lob_records[0]
        assert isinstance(lob, LineOfBearing)
        # Bearing unit vector is a unit vector in the local E-N plane.
        np.testing.assert_allclose(np.linalg.norm(lob.u_k), 1.0, atol=1e-12)
        # Anchor is a ground-projected point tens-to-hundreds of km out.
        assert np.linalg.norm(lob.p_k) > 1e3
        assert lob.sigma_deg > 0

    def test_deterministic_repeat_extraction(self, spiked_rslc):
        path, _k = spiked_rslc
        r1 = RslcRfiExtractor().extract(str(path))
        r2 = RslcRfiExtractor().extract(str(path))
        assert r1.flagged_blocks == r2.flagged_blocks
        assert [lob.to_dict() for lob in r1.lob_records] == [
            lob.to_dict() for lob in r2.lob_records
        ]


# ---------------------------------------------------------------------------
# Gate 3 criterion: S-SAR dead-range zero-stripe is NOT S-band RFI
# ---------------------------------------------------------------------------

class TestSsarDeadRangeStripe:
    def _profile_with_dead_stripe(self, n_az: int = 8, n_rg: int = 50, seed: int = RNG_SEED):
        """S-SAR azimuth-band power profile (dB) with a transmit dead-range
        zero-stripe at range columns 20-24 (5 of 50 columns = 10% of swath)."""
        rng = np.random.default_rng(seed)
        profile = -20.0 + rng.normal(0.0, 0.4, size=(n_az, n_rg))
        profile[:, 20:25] = 0.0  # dead-range gap: zero-intensity transmit stripe
        return profile

    def _dead_mask(self, n_az: int = 8, n_rg: int = 50):
        mask = np.zeros((n_az, n_rg))
        mask[:, 20:25] = 1.0
        return mask

    def test_dead_stripe_not_misclassified_as_s_band_rfi(self, tmp_path):
        profile = self._profile_with_dead_stripe()
        mask = self._dead_mask()
        path = build_rslc_fixture(
            tmp_path / "ssar_deadgap.h5",
            include_ssar=True,
            ssar_profile=profile,
            include_ssar_dead_mask=True,
            ssar_dead_mask=mask,
        )
        report = RslcRfiExtractor().extract(str(path))
        assert report.ssar is not None
        assert report.ssar.is_s_band_rfi is False
        # Dead gaps are excluded: baseline stays near -20 dB, no +3.5 dB jump.
        assert report.ssar.delta_n_s_db < 3.5
        assert report.ssar.dead_gap_excluded is True

    def test_unmasked_zero_stripe_inferred_and_excluded(self, tmp_path):
        """Products without an explicit mask: zero/NaN stripes inferred."""
        profile = self._profile_with_dead_stripe()
        path = build_rslc_fixture(
            tmp_path / "ssar_nomask.h5",
            include_ssar=True,
            ssar_profile=profile,
            include_ssar_dead_mask=False,
        )
        report = RslcRfiExtractor().extract(str(path))
        assert report.ssar is not None
        assert report.ssar.is_s_band_rfi is False
        assert report.ssar.dead_gap_excluded is False  # no explicit mask dataset

    def test_genuine_s_band_burst_is_detected(self, tmp_path):
        """Control: a real broadband burst (>3.5 dB over >30% of the valid
        swath, dead stripe still excluded) MUST classify as S-band RFI."""
        rng = np.random.default_rng(RNG_SEED)
        n_az, n_rg = 8, 50
        profile = -20.0 + rng.normal(0.0, 0.4, size=(n_az, n_rg))
        profile[:, 20:25] = 0.0  # dead-range stripe stays dead
        profile[3, :20] += 6.0  # azimuth-row burst over 20/45 valid columns
        profile[3, 25:] += 6.0  # -> 44% of the valid swath elevated
        mask = self._dead_mask()
        path = build_rslc_fixture(
            tmp_path / "ssar_burst.h5",
            include_ssar=True,
            ssar_profile=profile,
            include_ssar_dead_mask=True,
            ssar_dead_mask=mask,
        )
        report = RslcRfiExtractor().extract(str(path))
        assert report.ssar.is_s_band_rfi is True
        assert report.ssar.elevated_swath_fraction > 0.30
        assert report.ssar.delta_n_s_db > 3.5

    def test_pure_l_product_has_no_ssar_result(self, clean_rslc):
        report = RslcRfiExtractor().extract(str(clean_rslc))
        assert report.ssar is None


# ---------------------------------------------------------------------------
# Band attribution (spec section 2.1 item 3)
# ---------------------------------------------------------------------------

class TestBandAttribution:
    def test_l_only_narrowband_tones_label_gps_l2_jammer(self):
        a = attribute_band(l_band_rfi=True, s_band_rfi=False, tone_rank_mean=2.0)
        assert a.label == GPS_L2_JAMMER_CANDIDATE.label
        assert a.gps_l1_observed is False  # GPS_L1_UNOBSERVED flag

    def test_l_only_chirped_labels_l_band_ew_radar(self):
        a = attribute_band(l_band_rfi=True, s_band_rfi=False, tone_rank_mean=7.0)
        assert a.label == L_BAND_EW_RADAR.label

    def test_l_only_without_tone_rank_defaults_to_ew_radar(self):
        a = attribute_band(l_band_rfi=True, s_band_rfi=False, tone_rank_mean=None)
        assert a.label == L_BAND_EW_RADAR.label

    def test_s_only_labels_s_band_acq_radar(self):
        a = attribute_band(l_band_rfi=False, s_band_rfi=True)
        assert a.label == S_BAND_ACQ_RADAR.label

    def test_simultaneous_l_and_s_labels_wideband_complex(self):
        a = attribute_band(l_band_rfi=True, s_band_rfi=True)
        assert a.label == WIDEBAND_EW_COMPLEX.label
        assert a.priority == 3  # highest strategic priority

    def test_gnss_l1_is_1575mhz_outside_l_channel(self):
        """GPS L1 (1575.42 MHz) is outside 1219-1296 MHz: it is never
        directly observed by NISAR — hence the GPS_L1_UNOBSERVED flag."""
        lo, hi = 1219.0, 1296.0
        assert not (lo <= 1575.42 <= hi)

    def test_spike_with_low_tone_rank_attributed_via_report(self, spiked_rslc):
        """End-to-end: the spiked L fixture (tone rank 2.0) attributes as a
        GPS L2 jammer candidate with GPS L1 explicitly unobserved."""
        path, _k = spiked_rslc
        report = RslcRfiExtractor().extract(str(path))
        assert report.attribution is not None
        assert report.attribution.label == GPS_L2_JAMMER_CANDIDATE.label
        assert report.attribution.gps_l1_observed is False


# ---------------------------------------------------------------------------
# Zero-Doppler geometry sanity (spherical earth approximation, documented)
# ---------------------------------------------------------------------------

class TestZeroDopplerGeometry:
    def test_look_direction_is_perpendicular_to_velocity(self):
        """Zero-Doppler condition: d . v_sat = 0 (the look plane contains
        only stationary targets w.r.t. the pass)."""
        _, pos, vel = circular_orbit(4)
        for i in range(4):
            anchor, look, hit = zero_doppler_ground_projection(
                pos[i], vel[i], look_side=1
            )
            assert abs(float(np.dot(look, vel[i]))) < 1e-3 * np.linalg.norm(vel[i])

    def test_intersection_lands_on_the_sphere(self):
        _, pos, vel = circular_orbit(4)
        _anchor, _look, hit = zero_doppler_ground_projection(pos[2], vel[2])
        from rfi.rslc_rfi_extractor import EARTH_RADIUS_M
        np.testing.assert_allclose(np.linalg.norm(hit), EARTH_RADIUS_M, rtol=1e-9)

    def test_left_look_mirrors_right_look_across_orbit_plane(self):
        """Right vs left look: the ground intersections are point-reflections
        through the subsatellite scene origin (the orbit plane bisects the
        two look swaths; the fixture orbit plane is tilted by its z-velocity
        component, so both E and N components flip sign)."""
        _, pos, vel = circular_orbit(2)
        a_right, _, _ = zero_doppler_ground_projection(pos[0], vel[0], look_side=1)
        a_left, _, _ = zero_doppler_ground_projection(pos[0], vel[0], look_side=-1)
        assert a_right[0] == pytest.approx(-a_left[0], abs=1.0)
        assert a_right[1] == pytest.approx(-a_left[1], abs=1.0)
        assert np.linalg.norm(a_right) == pytest.approx(np.linalg.norm(a_left), rel=1e-9)


# ---------------------------------------------------------------------------
# Block statistics (spec section 2.1 item 1: median + 4 sigma_MAD)
# ---------------------------------------------------------------------------

class TestBlockStatistics:
    def test_median_plus_4mad_threshold_math(self):
        x = np.concatenate(
            [np.full(63, 0.01), [0.42]]
        )
        flagged, med, sigma, thr = RslcRfiExtractor.flag_rfi_blocks(x)
        # 63 identical values + one spike: MAD = 0 -> threshold = median.
        assert med == pytest.approx(0.01)
        assert sigma < 1e-6
        assert thr == pytest.approx(0.01)
        assert flagged == [63]

    def test_sub_threshold_bump_is_not_flagged(self):
        """A 0.02 bump above a 0.04 background exceeds nothing: not flagged."""
        x = np.full(64, 0.04)
        x[10] = 0.02
        flagged, _, _, _ = RslcRfiExtractor.flag_rfi_blocks(x)
        assert flagged == []

    def test_tau_gate_blocks_marginal_median_excursion(self):
        """rfiLikelihood above median+4sigma but below tau_rfi is NOT flagged
        (both spec conditions must hold)."""
        x = np.zeros(64)
        x[7] = 0.03  # > 0 + 0 = threshold, but < tau_rfi = 0.05
        flagged, _, _, _ = RslcRfiExtractor.flag_rfi_blocks(x)
        assert flagged == []

    def test_slow_time_length_mismatch_degrades_with_warning(self, tmp_path):
        path = tmp_path / "misaligned.h5"
        rfi = np.zeros(64)
        rfi[9] = 0.5
        build_rslc_fixture(
            path,
            rfi_likelihood=rfi,
            slow_time=np.arange(10, dtype=float),  # deliberately short axis
        )
        report = RslcRfiExtractor().extract(str(path))
        mismatch = [w for w in report.warnings if "misaligned" in w.impact or "length" in w.impact]
        assert any(w.key == "slowTime" for w in mismatch)
        # Extraction still flagged the spike using block indices as time.
        assert 9 in report.flagged_blocks


# ---------------------------------------------------------------------------
# Report hygiene: no fake telemetry, honest tempo label
# ---------------------------------------------------------------------------

class TestReportContract:
    def test_to_dict_carries_computed_kpis_and_tempo_label(self, spiked_rslc):
        path, k = spiked_rslc
        d = RslcRfiExtractor().extract(str(path)).to_dict()
        assert d["rfi_streak_count"] == len(d["flagged_blocks"])
        assert d["tau_rfi"] == 0.05
        assert d["n_slow_time_blocks"] == 64
        # Honest operational tempo (spec section 0 rule 2).
        assert d["tempo_label"] == "STRATEGIC PATTERN-OF-LIFE / EOB"
        # Physics provenance: the flagging statistics come from the array.
        assert d["background_median"] is not None
        assert d["mad_sigma"] is not None
        assert d["threshold_statistic"] is not None

    def test_no_unscientific_claims_in_module_source(self):
        """Spec section 0 rule 2: banned marketing tokens never appear."""
        import rfi.rslc_rfi_extractor as mod
        import inspect

        src = inspect.getsource(mod).lower()
        for banned in ["real-time", "live tracking", "aircraft passive radar", "math.random"]:
            assert banned not in src, f"banned token {banned!r} found in module source"

    def test_open_handle_extraction_matches_path_extraction(self, spiked_rslc):
        path, _k = spiked_rslc
        via_path = RslcRfiExtractor().extract(str(path))
        with h5py.File(path, "r") as hf:
            via_handle = RslcRfiExtractor().extract(hf)
        assert via_path.flagged_blocks == via_handle.flagged_blocks
        assert via_path.rfi_streak_count == via_handle.rfi_streak_count
