"""Sprint-4 verification gate (spec §4.1, row 4; spec §0; §4.2 Loop B).

Five mandatory proofs:
  (1) /v3/rf-ellipses returns strict RFC-7946 GeoJSON with IMMUTABLE
      PROVENANCE (granule_ids, crid_l, crid_s, beta_fitted,
      crossing_angle_deg, engine_git_sha, pipeline_latency_hours) on EVERY
      feature — spec §4.2 guardrail 4.
  (2) /v3/coupled-cues renders an RF_LOCKED_PAD cue with p_joint and
      compression_ratio, plus a PENDING_CONFIRMATION case for
      LOW_GDOP_SINGLE_ORBIT or first-cycle ACTIVE_EARTHWORK — spec §4.2.3.
  (3) /v3/loop-health reports scheduler/watchdog/store health HONESTLY:
      degraded and failed subsystems surface as such (spec §0.1).
  (4) NaN/Infinity serialization is IMPOSSIBLE: attempted leaks produce a
      clean structured 500, never corrupt JSON.
  (5) drift_watchdog auto-quarantines a synthetic corrupted frame
      (> 25% pixels > 2.5 sigma) and the rolling baseline remains untouched
      — spec §4.2 stage 2.

All fixtures are civilian open-scene proxies with seeded PRNG (numpy
default_rng(2026)); no real military coordinates (spec §0.6). No network:
the scheduler uses StaticCatalogSource and git sha is injected.
"""

from __future__ import annotations

import datetime as dt
import json
import math
import sys
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

PY_AEGIS_ROOT = Path(__file__).resolve().parents[1]
if str(PY_AEGIS_ROOT) not in sys.path:
    sys.path.insert(0, str(PY_AEGIS_ROOT))

# Deterministic scenario clock (civilian proxy scene, seeded PRNG only).
SCENARIO_NOW = dt.datetime(2026, 12, 23, 12, 0, tzinfo=dt.timezone.utc)


def hours(n: float) -> dt.timedelta:
    return dt.timedelta(hours=n)


def at(days_offset: float, hour: int = 10) -> dt.datetime:
    return (SCENARIO_NOW - dt.timedelta(days=days_offset)).replace(
        hour=hour, minute=0, second=0
    )

from api.server import (  # noqa: F401
    CONFIRMED,
    GDOP_HIGH,
    GDOP_LOW,
    PENDING_CONFIRMATION,
    POOR_GEOMETRY_BADGE,
    AegisEngine,
    BearingLine,
    GeoJSONFeature,
    GeoJSONFeatureCollection,
    PadCueRecord,
    RfEllipseRecord,
    assert_all_finite,
    create_app,
    finite_json_dumps,
)
from autonomous.drift_watchdog import (  # noqa: F401
    AUDIT_PASS,
    MAX_COREG_RMS_PX,
    MAX_STORM_PIXEL_FRACTION,
    QUARANTINE_FRAME,
    STORM_SIGMA_THRESHOLD,
    DriftWatchdog,
    FrameCandidate,
    InstrumentGap,
    storm_stats,
)
from autonomous.feedback_store import FeedbackStore
from autonomous.orbit_scheduler import (  # noqa: F401
    CRID_L2_GCOV_PROVISIONAL,
    CRID_L2_GCOV_VALIDATED,
    CRID_S_GCOV,
    NISAR_LATENCY_HOURS_MAX,
    NISAR_LATENCY_HOURS_MIN,
    NISAR_REPEAT_CYCLE_DAYS,
    TEMPO_LABEL,
    GranuleRecord,
    OrbitScheduler,
    StaticCatalogSource,
    TrackedFrame,
    crid_fenced_reason,
    validate_crid_pair,
)

CRID_L = CRID_L2_GCOV_VALIDATED
CRID_S = CRID_S_GCOV
GID_L1 = "NISAR_L1_RSLC_20261201T100000_P05036_F141.h5"
GID_L2 = "NISAR_L1_RSLC_20261208T100000_P05036_F141.h5"


def make_bearing(lon, lat, az, sigma, gid, crid, instrument="L_BAND"):
    return BearingLine(
        origin_lon=lon, origin_lat=lat, azimuth_deg=az, sigma_deg=sigma,
        granule_id=gid, crid=crid, instrument=instrument,
    )


def make_ellipse(ellipse_id, lon, lat, a95, b95, orient, cep, theta, gdop,
                  gids, beta=0.82, band="L_BAND"):
    return RfEllipseRecord(
        ellipse_id=ellipse_id, lon=lon, lat=lat, a95_km=a95, b95_km=b95,
        orientation_deg=orient, cep50_km=cep, theta_cross_deg=theta,
        gdop_status=gdop, emitter_band=band, bearings=(),
        granule_ids=tuple(gids), crid_l=CRID_L, crid_s=CRID_S,
        beta_fitted=beta, pipeline_latency_hours=48.0,
    )


def make_cue(cue_id, lon, lat, *, ellipse_id, d_m, w_rf, p_joint, phase,
             cycles, gdop, theta=None, area=1600.0, coupling="RF_LOCKED_PAD",
             track=42, frame=141, direction="ASCENDING"):
    return PadCueRecord(
        cue_id=cue_id, lon=lon, lat=lat, pad_area_m2=area,
        z_struct=4.1, z_div=3.2, phase_state=phase, cycle_count=cycles,
        ellipse_id=ellipse_id, d_mahalanobis=d_m, w_rf=w_rf, p_joint=p_joint,
        compression_ratio=None, coupling_status=coupling, gdop_status=gdop,
        track=track, frame=frame, orbit_direction=direction,
        granule_ids=(GID_L1, GID_L2), crid_l=CRID_L, crid_s=CRID_S,
        beta_fitted=0.82, crossing_angle_deg=theta,
        pipeline_latency_hours=48.0,
    )


# ---------------------------------------------------------------------------
# Deterministic civilian scenario fixtures
# ---------------------------------------------------------------------------
@pytest.fixture()
def cross_orbit_ellipse():
    """68-deg cross-orbit lock: tight ~1.6 km circle (spec §2.2, §3.3)."""
    return make_ellipse(
        "ELL-01", 48.5120, 30.4120, a95=1.6, b95=1.6, orient=12.0,
        cep=1.02, theta=68.0, gdop=GDOP_HIGH, gids=[GID_L1, GID_L2],
    )


@pytest.fixture()
def single_orbit_ellipse():
    """8.1-deg single-orbit LOW_GDOP fix: elongated 6.3 km cigar (§2.2.3)."""
    return make_ellipse(
        "ELL-02", 48.6120, 30.3120, a95=6.3, b95=0.5, orient=102.0,
        cep=2.4, theta=8.1, gdop=GDOP_LOW, gids=[GID_L1],
    )


@pytest.fixture()
def locked_pad_cue(cross_orbit_ellipse):
    """HARDENED_RELOCK sub-canopy pad inside ELL-01, d_M=0.7 (spec §2.4)."""
    return make_cue(
        "CUE-01", 48.5124, 30.4121, ellipse_id="ELL-01", d_m=0.7,
        w_rf=math.exp(-0.5 * 0.7 ** 2), p_joint=0.91,
        phase="HARDENED_RELOCK", cycles=3, gdop=GDOP_HIGH, theta=68.0,
    )


@pytest.fixture()
def low_gdop_pending_cue(single_orbit_ellipse):
    """Pad coupled only to a LOW_GDOP fix -> must be HITL-held (§4.2.3)."""
    return make_cue(
        "CUE-02", 48.6123, 30.3122, ellipse_id="ELL-02", d_m=1.1,
        w_rf=0.55, p_joint=0.62, phase="PERSISTENT_ANOMALY", cycles=2,
        gdop=GDOP_LOW, theta=8.1,
    )


@pytest.fixture()
def first_cycle_earthwork_cue(cross_orbit_ellipse):
    """First-cycle ACTIVE_EARTHWORK -> must be HITL-held (§4.2.3)."""
    return make_cue(
        "CUE-03", 48.5122, 30.4119, ellipse_id="ELL-01", d_m=0.9,
        w_rf=0.67, p_joint=0.74, phase="ACTIVE_EARTHWORK", cycles=1,
        gdop=GDOP_HIGH, theta=68.0,
    )


@pytest.fixture()
def store():
    return FeedbackStore(":memory:", now_utc=SCENARIO_NOW)


@pytest.fixture()
def engine(store, cross_orbit_ellipse, single_orbit_ellipse,
           locked_pad_cue, low_gdop_pending_cue, first_cycle_earthwork_cue):
    return AegisEngine(
        ellipses=[cross_orbit_ellipse, single_orbit_ellipse],
        cues=[locked_pad_cue, low_gdop_pending_cue, first_cycle_earthwork_cue],
        scheduler=None, watchdog=None, store=store,
        git_sha_provider=lambda: "testsha0001",
    )


@pytest.fixture()
def client(engine):
    app = create_app(engine)
    with TestClient(app) as c:
        yield c


# ===========================================================================
# PROOF 1 — /v3/rf-ellipses: strict RFC-7946 GeoJSON + provenance on every feature
# ===========================================================================
class TestRfEllipses:
    def test_returns_valid_rfc7946_feature_collection(self, client):
        r = client.get("/v3/rf-ellipses")
        assert r.status_code == 200
        fc = r.json()
        assert fc["type"] == "FeatureCollection"
        assert isinstance(fc["features"], list) and len(fc["features"]) == 2
        for feat in fc["features"]:
            assert feat["type"] == "Feature"
            assert feat["geometry"]["type"] == "Polygon"
            ring = feat["geometry"]["coordinates"][0]
            # RFC-7946 §3.1.6: linear ring closed with >= 4 positions,
            # lon/lat order, lon in [-180, 180], lat in [-90, 90]
            assert len(ring) >= 4
            assert ring[0] == ring[-1]
            for lon, lat in ring:
                assert -180.0 <= lon <= 180.0
                assert -90.0 <= lat <= 90.0

    def test_every_feature_carries_full_immutable_provenance(self, client):
        required = {
            "granule_ids", "crid_l", "crid_s", "beta_fitted",
            "crossing_angle_deg", "engine_git_sha", "pipeline_latency_hours",
        }
        r = client.get("/v3/rf-ellipses")
        fc = r.json()
        assert fc["type"] == "FeatureCollection"
        for feat in fc["features"]:
            props = feat["properties"]
            missing = required - set(props.keys())
            assert not missing, f"feature {feat['id']} missing {missing}"
            assert isinstance(props["granule_ids"], list) and props["granule_ids"]
            assert props["crid_l"] == CRID_L
            assert props["crid_s"] == CRID_S
            assert 0.0 <= props["beta_fitted"] <= 1.5
            assert props["engine_git_sha"] == "testsha0001"  # injected fake
            assert NISAR_LATENCY_HOURS_MIN <= props["pipeline_latency_hours"] <= NISAR_LATENCY_HOURS_MAX

    def test_provenance_is_immutable_across_requests(self, client):
        """Two reads produce byte-identical provenance (court-grade ledger)."""
        a = client.get("/v3/rf-ellipses").json()
        b = client.get("/v3/rf-ellipses").json()
        pa = [f["properties"] for f in sorted(a["features"], key=lambda f: f["id"])]
        pb = [f["properties"] for f in sorted(b["features"], key=lambda f: f["id"])]
        assert pa == pb

    def test_low_crossing_angle_surfaces_poor_geometry_badge(self, client):
        """Spec §0.2: theta_cross < 20 deg MUST show POOR_GEOMETRY_GDOP."""
        fc = client.get("/v3/rf-ellipses").json()
        by_id = {f["id"]: f["properties"] for f in fc["features"]}
        # ELL-02: theta_cross = 8.1 deg, LOW_GDOP -> must be badged
        assert by_id["ELL-02"]["theta_cross_deg"] < 20.0
        assert POOR_GEOMETRY_BADGE in by_id["ELL-02"]["warning_badges"]
        assert by_id["ELL-02"]["gdop_status"] == GDOP_LOW
        # ELL-01: 68 deg cross-orbit lock -> no badge
        assert POOR_GEOMETRY_BADGE not in by_id["ELL-01"]["warning_badges"]

    def test_tempo_label_is_strategic_eob_not_realtime(self, client):
        fc = client.get("/v3/rf-ellipses").json()
        assert fc["properties"]["tempo_label"] == TEMPO_LABEL
        body = json.dumps(fc)
        assert "real-time" not in body.lower()
        assert "live tracking" not in body.lower()

    def test_strict_model_rejects_missing_provenance(self, engine):
        """The strict Pydantic model itself refuses featureless provenance."""
        bad_feature = {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [48.5, 30.4]},
            "properties": {"foo": "no provenance here"},
        }
        with pytest.raises(Exception):
            GeoJSONFeature.model_validate(bad_feature)

    def test_serializer_guard_raises_on_nonfinite_dict(self):
        with pytest.raises(ValueError):
            finite_json_dumps({"x": float("nan")})
        with pytest.raises(ValueError):
            finite_json_dumps({"nested": [1.0, {"deep": float("inf")}]})
        # clean tree passes
        assert finite_json_dumps({"ok": 1.5}) == '{"ok": 1.5}'


# ===========================================================================
# PROOF 2 — /v3/coupled-cues: RF_LOCKED_PAD, P_joint, compression, HITL holds
# ===========================================================================
class TestCoupledCues:
    def test_rf_locked_pad_renders_p_joint_and_compression(self, client, locked_pad_cue):
        r = client.get("/v3/coupled-cues")
        assert r.status_code == 200
        fc = r.json()
        assert fc["type"] == "FeatureCollection"
        by_id = {f["id"]: f["properties"] for f in fc["features"]}
        locked = by_id["CUE-01"]
        assert locked["coupling_status"] == "RF_LOCKED_PAD"
        assert locked["p_joint"] > 0.85  # spec §2.4 worked example
        assert locked["w_rf"] == pytest.approx(math.exp(-0.5 * 0.49), rel=1e-6)
        # compression ratio = ellipse area / pad area (spec §2.4.5)
        ellipse_area_m2 = math.pi * 1600.0 * 1600.0  # a95=b95=1.6 km circle
        expected_ratio = ellipse_area_m2 / locked["pad_area_m2"]
        assert locked["compression_ratio"] == pytest.approx(expected_ratio, rel=1e-3)
        assert locked["compression_ratio"] > 5000.0  # spec §4.1 Sprint 3 KPI
        assert locked["alert_status"] == CONFIRMED  # multi-cycle hardened relock

    def test_provenance_on_every_cue_feature(self, client):
        required = {
            "granule_ids", "crid_l", "crid_s", "beta_fitted",
            "crossing_angle_deg", "engine_git_sha", "pipeline_latency_hours",
        }
        fc = client.get("/v3/coupled-cues").json()
        assert len(fc["features"]) == 3
        for feat in fc["features"]:
            missing = required - set(feat["properties"].keys())
            assert not missing, f"{feat['id']} missing {missing}"

    def test_low_gdop_cue_held_pending_confirmation(self, client):
        """Spec §4.2.3: LOW_GDOP_SINGLE_ORBIT coupling -> PENDING_CONFIRMATION."""
        fc = client.get("/v3/coupled-cues").json()
        by_id = {f["id"]: f["properties"] for f in fc["features"]}
        held = by_id["CUE-02"]
        assert held["gdop_status"] == GDOP_LOW
        assert held["alert_status"] == PENDING_CONFIRMATION
        assert held["hold_reason"] == GDOP_LOW
        assert POOR_GEOMETRY_BADGE in held["warning_badges"]
        # counted honestly in the collection summary
        assert fc["properties"]["n_pending_confirmation"] >= 1.0

    def test_first_cycle_active_earthwork_held_pending(self, client):
        """Spec §4.2.3: first-cycle ACTIVE_EARTHWORK -> PENDING_CONFIRMATION."""
        fc = client.get("/v3/coupled-cues").json()
        by_id = {f["id"]: f["properties"] for f in fc["features"]}
        first = by_id["CUE-03"]
        assert first["phase_state"] == "ACTIVE_EARTHWORK"
        assert first["cycle_count"] == 1
        assert first["alert_status"] == PENDING_CONFIRMATION
        assert first["hold_reason"] == "FIRST_CYCLE_ACTIVE_EARTHWORK"

    def test_multi_cycle_earthwork_releases(self, client):
        """Second-cycle earthwork is persistent evidence — no HITL hold."""
        engine = client.app.state.engine
        released = make_cue(
            "CUE-04", 48.5123, 30.4120, ellipse_id="ELL-01", d_m=0.8,
            w_rf=0.73, p_joint=0.88, phase="ACTIVE_EARTHWORK", cycles=2,
            gdop=GDOP_HIGH, theta=68.0,
        )
        engine.cues.append(released)
        fc = client.get("/v3/coupled-cues").json()
        by_id = {f["id"]: f["properties"] for f in fc["features"]}
        assert by_id["CUE-04"]["alert_status"] == CONFIRMED
        assert by_id["CUE-04"]["hold_reason"] is None

    def test_cue_feature_counts_match_summary(self, client):
        fc = client.get("/v3/coupled-cues").json()
        n_locked = sum(
            1 for f in fc["features"]
            if f["properties"]["coupling_status"] == "RF_LOCKED_PAD"
        )
        n_pending = sum(
            1 for f in fc["features"]
            if f["properties"]["alert_status"] == PENDING_CONFIRMATION
        )
        assert fc["properties"]["n_rf_locked"] == float(n_locked)
        assert fc["properties"]["n_pending_confirmation"] == float(n_pending)


# ===========================================================================
# PROOF 3 — /v3/loop-health: honest reporting (spec §0.1 zero fake telemetry)
# ===========================================================================
def build_full_engine(store, *, catalog_fail=False, quarantine=False):
    """Assemble an engine with real scheduler/watchdog/store wired up."""
    good_granule = GranuleRecord(
        granule_id=GID_L1, track=42, frame=141, orbit_direction="ASCENDING",
        crid=CRID_L, acquisition_time=at(13),
    )
    if catalog_fail:
        catalog = StaticCatalogSource(fail_with=RuntimeError("CMR unreachable"))
    else:
        catalog = StaticCatalogSource([good_granule])
    frame = TrackedFrame(
        track=42, frame=141, orbit_direction="ASCENDING", crid=CRID_L,
        last_acquisition=at(14), aoi_lat=30.4120, aoi_lon=48.5120,
        opposite_direction_tracked=True,
    )
    scheduler = OrbitScheduler(catalog, [frame], SCENARIO_NOW)
    watchdog = DriftWatchdog(
        SCENARIO_NOW,
        instrument_gaps=[InstrumentGap(
            "L_BAND", at(14.5), at(13.5), "SYN comms calibration outage"
        )],
        store=store,
    )
    watchdog.seed_baseline(
        42, 141, "ASCENDING", CRID_L, [GID_L1], at(14)
    )
    if quarantine:
        # a corrupted candidate (>25% pixels > 2.5 sigma) lands for audit
        rng = np.random.default_rng(2026)
        base = rng.normal(0.0, 1.0, (100, 100))
        field = np.where(rng.random((100, 100)) < 0.40, 12.0, base)
        bad_cand = FrameCandidate(
            granule_id="NISAR_L1_RSLC_STORM_P05036.h5", track=42, frame=141,
            orbit_direction="ASCENDING", crid=CRID_L,
            acquisition_time=at(1), coreg_rms_px=0.18,
            residual_field=field,
        )
        watchdog.audit(bad_cand)
    return AegisEngine([], [], scheduler, watchdog, store,
                       git_sha_provider=lambda: "testsha0001")


class TestLoopHealth:
    def test_healthy_when_all_subsystems_pass(self, store):
        engine = build_full_engine(store)
        app = create_app(engine)
        with TestClient(app) as c:
            engine.scheduler.poll()  # successful poll -> healthy scheduler
            r = c.get("/v3/loop-health")
            assert r.status_code == 200
            h = r.json()
            assert h["overall"] == "healthy"
            assert h["scheduler"]["state"] == "healthy"
            assert h["watchdog"]["state"] == "healthy"
            assert h["store"]["state"] == "healthy"
            assert h["tempo_label"] == TEMPO_LABEL
            assert h["nisar_latency_hours"] == "36-72"

    def test_degraded_reported_not_hidden_quarantine(self, store):
        """A quarantined frame makes the loop DEGRADED — reported honestly."""
        engine = build_full_engine(store, quarantine=True)
        app = create_app(engine)
        with TestClient(app) as c:
            engine.scheduler.poll()
            h = c.get("/v3/loop-health").json()
            assert h["overall"] == "degraded"
            assert h["watchdog"]["state"] == "degraded"
            assert h["watchdog"]["metrics"]["quarantined_frames"] == 1.0
            assert "quarantin" in h["watchdog"]["detail"].lower()

    def test_failed_reported_not_hidden_catalog_down(self, store):
        """Catalog unreachable -> scheduler FAILED surfaces in /v3/loop-health."""
        engine = build_full_engine(store, catalog_fail=True)
        app = create_app(engine)
        with TestClient(app) as c:
            engine.scheduler.poll()
            h = c.get("/v3/loop-health").json()
            assert h["overall"] == "failed"  # a failed subsystem fails the loop
            assert h["scheduler"]["state"] == "failed"
            assert "CMR unreachable" in h["scheduler"]["detail"]

    def test_failed_when_subsystem_unconfigured(self, store):
        """Missing subsystems are FAILED, never silently healthy (§0.1)."""
        engine = AegisEngine([], [], None, None, None,
                             git_sha_provider=lambda: "testsha0001")
        app = create_app(engine)
        with TestClient(app) as c:
            h = c.get("/v3/loop-health").json()
            assert h["overall"] == "failed"
            assert h["scheduler"]["state"] == "failed"
            assert h["watchdog"]["state"] == "failed"
            assert h["store"]["state"] == "failed"

    def test_never_polluted_state_masked_as_healthy(self, store):
        """Never-polled scheduler reports DEGRADED (honest mid-state)."""
        engine = build_full_engine(store)
        app = create_app(engine)
        with TestClient(app) as c:
            h = c.get("/v3/loop-health").json()
            assert h["scheduler"]["state"] == "degraded"
            assert "never polled" in h["scheduler"]["detail"]


# ===========================================================================
# PROOF 4 — NaN/Infinity serialization is IMPOSSIBLE (clean structured 500)
# ===========================================================================
class TestNaNImpossibleSerialization:
    def test_nan_leak_rf_ellipses_yields_structured_500(self, client):
        engine = client.app.state.engine
        engine.emit_injection("/v3/rf-ellipses")
        r = client.get("/v3/rf-ellipses")
        assert r.status_code == 500
        body = r.json()
        assert body["error"] == "NON_FINITE_JSON_BLOCKED"
        assert body["type"] == "structured_error"
        assert "nan" in body["detail"].lower()
        # the body itself is VALID JSON (parseable, no NaN token)
        raw = r.text
        assert "NaN" not in raw and "Infinity" not in raw

    def test_nan_leak_coupled_cues_yields_structured_500(self, client):
        engine = client.app.state.engine
        engine.emit_injection("/v3/coupled-cues")
        r = client.get("/v3/coupled-cues")
        assert r.status_code == 500
        assert r.json()["error"] == "NON_FINITE_JSON_BLOCKED"

    def test_recovery_after_blocked_leak(self, client):
        """After the guard fires, subsequent requests are clean again."""
        engine = client.app.state.engine
        engine.emit_injection("/v3/rf-ellipses")
        assert client.get("/v3/rf-ellipses").status_code == 500
        r2 = client.get("/v3/rf-ellipses")
        assert r2.status_code == 200
        assert len(r2.json()["features"]) == 2

    def test_pydantic_rejects_nonfinite_floats(self):
        """Strict models reject non-finite floats at validation (§4.1)."""
        with pytest.raises(Exception):
            GeoJSONFeature.model_validate({
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [float("nan"), 30.4]},
                "properties": {k: 0.0 for k in (
                    "granule_ids", "crid_l", "crid_s", "beta_fitted",
                    "crossing_angle_deg", "engine_git_sha", "pipeline_latency_hours",
                )},
            })
        with pytest.raises(Exception):
            GeoJSONFeature.model_validate({
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [48.5, 30.4]},
                "properties": {
                    "granule_ids": ["g"], "crid_l": CRID_L, "crid_s": CRID_S,
                    "beta_fitted": float("inf"), "crossing_angle_deg": 45.0,
                    "engine_git_sha": "x", "pipeline_latency_hours": 48.0,
                },
            })

    def test_no_nan_in_any_normal_response_body(self, client):
        for route in ("/v3/rf-ellipses", "/v3/coupled-cues", "/v3/loop-health"):
            r = client.get(route)
            assert r.status_code == 200
            assert "NaN" not in r.text and "Infinity" not in r.text
            json.loads(r.text)  # every body is valid strict JSON


# ===========================================================================
# PROOF 5 — drift_watchdog auto-quarantine + baseline untouched (§4.2 stage 2)
# ===========================================================================
class TestDriftWatchdogQuarantine:
    def _watchdog(self, store):
        wd = DriftWatchdog(
            SCENARIO_NOW,
            instrument_gaps=[InstrumentGap(
                "L_BAND", at(14.5), at(13.5), "SYN comms calibration outage"
            )],
            store=store,
        )
        wd.seed_baseline(42, 141, "ASCENDING", CRID_L, ["BASELINE_GID_0"], at(14))
        return wd

    def test_corrupted_frame_auto_quarantined_baseline_untouched(self, store):
        """>25% pixels > 2.5 sigma -> QUARANTINE_FRAME, baseline intact."""
        wd = self._watchdog(store)
        before = wd.baseline(42, 141, "ASCENDING")

        rng = np.random.default_rng(2026)
        base = rng.normal(0.0, 1.0, (100, 100))
        # 40% of pixels spiked to 12 sigma -> deterministic frame-wide storm
        field = np.where(rng.random((100, 100)) < 0.40, 12.0, base)
        cand = FrameCandidate(
            granule_id="NISAR_L1_RSLC_STORM_P05036.h5", track=42, frame=141,
            orbit_direction="ASCENDING", crid=CRID_L,
            acquisition_time=at(2), coreg_rms_px=0.18, residual_field=field,
        )
        report = wd.audit(cand)

        assert report.status == QUARANTINE_FRAME
        storm = [f for f in report.findings if f.check == "FRAME_STORM_ANOMALY"][0]
        assert not storm.passed
        assert storm.measured["storm_fraction"] > MAX_STORM_PIXEL_FRACTION
        # quarantined in the structured log
        qlog = wd.quarantine_log(42, 141, "ASCENDING")
        assert len(qlog) == 1
        assert qlog[0]["alert_type"] == QUARANTINE_FRAME
        assert qlog[0]["baseline_untouched"] is True
        # baseline remains byte-identical: never corrupted
        after = wd.baseline(42, 141, "ASCENDING")
        assert after == before
        # structured alert persisted to the store
        alerts = store.list_alerts(QUARANTINE_FRAME)
        assert len(alerts) == 1
        assert alerts[0]["granule_id"] == "NISAR_L1_RSLC_STORM_P05036.h5"

    def test_commit_refuses_quarantined_report(self, store):
        """The only baseline write path refuses failed audits by construction."""
        wd = self._watchdog(store)
        rng = np.random.default_rng(7)
        base = rng.normal(0.0, 1.0, (64, 64))
        field = np.where(rng.random((64, 64)) < 0.5, 15.0, base)
        cand = FrameCandidate(
            granule_id="NISAR_L1_RSLC_BAD.h5", track=42, frame=141,
            orbit_direction="ASCENDING", crid=CRID_L,
            acquisition_time=at(2), coreg_rms_px=0.2, residual_field=field,
        )
        report = wd.audit(cand)
        with pytest.raises(PermissionError):
            wd.commit(report)
        assert wd.baseline(42, 141, "ASCENDING")["granule_ids"] == ["BASELINE_GID_0"]

    def test_calm_frame_passes_and_commits(self, store):
        rng = np.random.default_rng(11)
        field = rng.normal(0.0, 1.0, (64, 64))
        wd = self._watchdog(store)
        cand = FrameCandidate(
            granule_id="NISAR_L1_RSLC_OK_P05036.h5", track=42, frame=141,
            orbit_direction="ASCENDING", crid=CRID_L,
            acquisition_time=at(2), coreg_rms_px=0.2, residual_field=field,
        )
        report = wd.audit(cand)
        assert report.status == AUDIT_PASS
        committed = wd.commit(report)
        assert committed["granule_ids"][-1] == "NISAR_L1_RSLC_OK_P05036.h5"

    def test_crid_fence_violation_quarantined(self, store):
        """P05023 provisional vs P05036 baseline -> quarantine, no diff."""
        wd = self._watchdog(store)
        before = wd.baseline(42, 141, "ASCENDING")
        cand = FrameCandidate(
            granule_id="NISAR_L1_RSLC_PROV_P05023.h5", track=42, frame=141,
            orbit_direction="ASCENDING", crid=CRID_L2_GCOV_PROVISIONAL,
            acquisition_time=at(2), coreg_rms_px=0.1,
            residual_field=np.zeros((16, 16)),
        )
        report = wd.audit(cand)
        assert report.status == QUARANTINE_FRAME
        crid = [f for f in report.findings if f.check == "CRID_CONSISTENCY"][0]
        assert not crid.passed and "CRID fence" in crid.detail
        assert wd.baseline(42, 141, "ASCENDING") == before

    def test_instrument_gap_date_quarantined(self, store):
        wd = self._watchdog(store)
        cand = FrameCandidate(
            granule_id="NISAR_L1_RSLC_GAP.h5", track=42, frame=141,
            orbit_direction="ASCENDING", crid=CRID_L,
            acquisition_time=at(14.1),  # inside the declared calibration gap
            coreg_rms_px=0.1, residual_field=np.zeros((16, 16)),
        )
        report = wd.audit(cand)
        assert report.status == QUARANTINE_FRAME
        gap = [f for f in report.findings if f.check == "INSTRUMENT_GAP_DATE"][0]
        assert not gap.passed and "instrument gap" in gap.detail

    def test_bad_coreg_quarantined(self, store):
        wd = self._watchdog(store)
        cand = FrameCandidate(
            granule_id="NISAR_L1_RSLC_SHIFT.h5", track=42, frame=141,
            orbit_direction="ASCENDING", crid=CRID_L,
            acquisition_time=at(2), coreg_rms_px=0.7,  # >= 0.5 px limit
            residual_field=np.zeros((16, 16)),
        )
        report = wd.audit(cand)
        assert report.status == QUARANTINE_FRAME
        coreg = [f for f in report.findings if f.check == "COREG_RMS"][0]
        assert not coreg.passed and coreg.measured["coreg_rms_px"] >= MAX_COREG_RMS_PX


# ===========================================================================
# Orbit scheduler — CRID fence, revisit windows, health honesty
# ===========================================================================
class TestOrbitScheduler:
    def test_crid_pair_validation_fence(self):
        assert validate_crid_pair(CRID_L, CRID_L) is True
        assert validate_crid_pair(CRID_L, CRID_L2_GCOV_PROVISIONAL) is False
        assert validate_crid_pair(CRID_L2_GCOV_PROVISIONAL, CRID_L) is False
        assert validate_crid_pair("", CRID_L) is False
        assert crid_fenced_reason(CRID_L, "P05023") is not None
        assert crid_fenced_reason(CRID_L, CRID_L) is None

    def test_mismatched_crid_never_paired(self):
        """P05023 granule arriving on a P05036 frame is fenced, not fused."""
        good = GranuleRecord(
            granule_id=GID_L1, track=42, frame=141, orbit_direction="ASCENDING",
            crid=CRID_L, acquisition_time=at(2),
        )
        prov = GranuleRecord(
            granule_id="NISAR_PROV_P05023.h5", track=42, frame=141,
            orbit_direction="ASCENDING", crid=CRID_L2_GCOV_PROVISIONAL,
            acquisition_time=at(1),
        )
        frame = TrackedFrame(42, 141, "ASCENDING", CRID_L, at(14))
        sched = OrbitScheduler(StaticCatalogSource([good, prov]), [frame], SCENARIO_NOW)
        result = sched.poll()
        assert result.healthy
        assert len(result.accepted) == 1 and result.accepted[0].granule_id == GID_L1
        assert len(result.fenced_crid_mismatch) == 1
        assert result.fenced_crid_mismatch[0].crid == CRID_L2_GCOV_PROVISIONAL
        # baseline unchanged by the fenced granule
        assert sched.frames["42:141:ASCENDING"].crid == CRID_L

    def test_new_baseline_triggers_automatic_fresh_reset(self):
        """Validated reprocessing P05023 -> P05036 starts a fresh baseline."""
        validated = GranuleRecord(
            granule_id="NISAR_REPROCESSED_P05036.h5", track=42, frame=141,
            orbit_direction="ASCENDING", crid=CRID_L,
            acquisition_time=at(2),
        )
        frame = TrackedFrame(42, 141, "ASCENDING", CRID_L2_GCOV_PROVISIONAL, at(14))
        resets = []
        sched = OrbitScheduler(
            StaticCatalogSource([validated]), [frame], SCENARIO_NOW,
            on_baseline_reset=lambda old, g: resets.append((old.crid, g.crid)),
        )
        result = sched.poll()
        assert len(result.baseline_resets) == 1
        assert resets == [(CRID_L2_GCOV_PROVISIONAL, CRID_L)]
        assert sched.frames["42:141:ASCENDING"].crid == CRID_L

    def test_revisit_windows_12_and_6_day(self):
        frame = TrackedFrame(
            42, 141, "ASCENDING", CRID_L, at(14),
            opposite_direction_tracked=True,
        )
        sched = OrbitScheduler(StaticCatalogSource([]), [frame], SCENARIO_NOW)
        windows = sched.upcoming_revisit_windows(horizon_cycles=2)
        assert len(windows) == 2
        # 6-day split cycle (both directions tracked): at(14) is 14 days ago
        first = windows[0]
        assert first.cycle_days == 6
        assert first.window_start_utc > SCENARIO_NOW
        assert first.earliest_data_utc == first.window_start_utc + hours(36)
        assert first.latest_data_utc == first.window_start_utc + hours(72)
        assert first.tempo_label == TEMPO_LABEL
        # single-direction: exact 12-day cycle
        solo = TrackedFrame(43, 142, "DESCENDING", CRID_L, at(3))
        sched2 = OrbitScheduler(StaticCatalogSource([]), [solo], SCENARIO_NOW)
        w2 = sched2.upcoming_revisit_windows(1)
        assert w2[0].cycle_days == NISAR_REPEAT_CYCLE_DAYS

    def test_catalog_failure_reported_not_hidden(self):
        frame = TrackedFrame(42, 141, "ASCENDING", CRID_L, at(14))
        sched = OrbitScheduler(
            StaticCatalogSource(fail_with=RuntimeError("CMR unreachable")),
            [frame], SCENARIO_NOW,
        )
        result = sched.poll()
        assert result.healthy is False
        assert result.catalog_ok is False
        assert any("CMR unreachable" in e for e in result.errors)


# ===========================================================================
# Feedback store — multi-cycle ledger, Drop->Re-Lock, HITL, FAR counters
# ===========================================================================
class TestFeedbackStore:
    def test_drop_relock_phase_transitions(self, store):
        lid = store.upsert_track(
            42, 141, "ASCENDING", CRID_L, "PERSISTENT_ANOMALY", "CUE-01",
            granule_ids=[GID_L1], cycle_count=1,
        )
        store.upsert_track(
            42, 141, "ASCENDING", CRID_L, "ACTIVE_EARTHWORK", "CUE-01",
            granule_ids=[GID_L1, GID_L2], cycle_count=2,
        )
        store.upsert_track(
            42, 141, "ASCENDING", CRID_L, "DROPPED", "CUE-01",
            granule_ids=[GID_L1, GID_L2], cycle_count=3,
        )
        store.upsert_track(
            42, 141, "ASCENDING", CRID_L, "HARDENED_RELOCK", "CUE-01",
            granule_ids=[GID_L1, GID_L2], cycle_count=4,
        )
        track = store.get_track(42, 141, "ASCENDING", "CUE-01")
        assert track["phase_state"] == "HARDENED_RELOCK"
        assert track["cycle_count"] == 4
        history = store.phase_history(lid)
        phases = [h["to_phase"] for h in history]
        # full Drop -> Re-Lock transition chain preserved
        assert phases == [
            "PERSISTENT_ANOMALY", "ACTIVE_EARTHWORK", "DROPPED", "HARDENED_RELOCK",
        ]

    def test_hitl_labels_recorded_and_quarantine_release(self, store):
        store.upsert_track(
            42, 141, "ASCENDING", CRID_L, "ACTIVE_EARTHWORK", "CUE-03",
            granule_ids=[GID_L1], cycle_count=1,
            pending_confirmation=True, hold_reason="FIRST_CYCLE_ACTIVE_EARTHWORK",
        )
        track = store.get_track(42, 141, "ASCENDING", "CUE-03")
        assert track["pending_confirmation"] is True
        store.record_hitl_label(
            track["ledger_id"], "CUE-03", "CONFIRMED_TRUE", analyst_id="analyst-1",
        )
        labels = store.list_hitl_labels("CUE-03")
        assert len(labels) == 1 and labels[0]["analyst_label"] == "CONFIRMED_TRUE"

    def test_far_per_1000_km2_counters(self, store):
        store.upsert_track(42, 141, "ASCENDING", CRID_L, "PERSISTENT_ANOMALY", "CUE-01")
        store.record_observed_km2(42, 141, "ASCENDING", 250.0)
        store.record_observed_km2(42, 141, "ASCENDING", 250.0)
        store.increment_alerts_emitted(42, 141, "ASCENDING")
        store.increment_alerts_emitted(42, 141, "ASCENDING")
        far = store.far_per_1000_km2(42, 141, "ASCENDING")
        assert far["km2_observed"] == pytest.approx(500.0)
        assert far["alerts_emitted"] == 2.0
        assert far["far_per_1000_km2"] == 0.0  # no CONFIRMED_FALSE yet
        # one HITL false alarm -> 2 false alarms per 1000 km^2
        lid = store.get_track(42, 141, "ASCENDING", "CUE-01")["ledger_id"]
        store.record_hitl_label(lid, "CUE-01", "CONFIRMED_FALSE")
        far = store.far_per_1000_km2(42, 141, "ASCENDING")
        assert far["far_per_1000_km2"] == pytest.approx(2.0)

    def test_invalid_hitl_label_rejected(self, store):
        with pytest.raises(ValueError):
            store.record_hitl_label(1, "CUE-X", "DEFINITELY_TRUE")

    def test_store_health_honest(self, store):
        assert store.healthy() is True
