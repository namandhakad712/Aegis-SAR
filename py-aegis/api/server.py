"""FastAPI server — AEGIS-SAR v3.0 Loop B runtime API (spec §4.2, §4.1 Sprint 4).

Routes:
  * GET /v3/rf-ellipses   — passive RF/ELINT 95% GDOP error ellipses
                            (RFC-7946 GeoJSON FeatureCollection)
  * GET /v3/coupled-cues — Channel-3 RF_LOCKED_PAD coupled cues
                            (RFC-7946 GeoJSON FeatureCollection)
  * GET /v3/loop-health   — honest Loop B subsystem health (spec §0.1)

Hard invariants enforced here (spec §0, §4.2):
  1. ZERO NaN/Infinity in JSON. Pydantic models reject non-finite floats
     (`allow_inf_nan=False` on every float field) and a custom JSON
     serializer guard (`assert_all_finite`) raises before FastAPI can emit
     corrupt JSON — the request handler converts that into a clean
     structured 500, never `NaN` in the body.
  2. Immutable provenance ledger (spec §4.2.4): every emitted GeoJSON
     feature carries granule_ids[], crid_l, crid_s, beta_fitted,
     crossing_angle_deg, engine_git_sha, pipeline_latency_hours.
  3. HITL quarantine (spec §4.2.3): LOW_GDOP_SINGLE_ORBIT fixes and
     first-cycle ACTIVE_EARTHWORK cues are held PENDING_CONFIRMATION.
  4. Geometry honesty (spec §0.2): theta_cross < 20 deg surfaces a
     POOR_GEOMETRY_GDOP badge on the ellipse feature.
  5. Tempo honesty: every collection carries the strategic EOB tempo label
     and honest NISAR L1/L2 latency 36-72 h; never "real-time".

The engine state is fully injectable (`AegisEngine`): tests construct the
app with synthetic-but-deterministic civilian fixtures and a fake
git-sha provider. Nothing in this module invents telemetry.
"""

from __future__ import annotations

import datetime as dt
import json
import logging
import math
import os
from dataclasses import dataclass, field
from typing import Any, Callable, Iterable, Literal, Protocol

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

# Import convention: `py-aegis/` is the sys.path root (the directory name
# contains a hyphen, so it cannot be an importable package); subpackages
# are imported as top-level packages. tests/conftest.py prepends the root.
from autonomous.drift_watchdog import (
    AUDIT_PASS,
    DriftWatchdog,
    FrameCandidate,
    MAX_COREG_RMS_PX,
    MAX_STORM_PIXEL_FRACTION,
    QUARANTINE_FRAME,
    STORM_SIGMA_THRESHOLD,
    storm_stats,
)
from autonomous.feedback_store import FeedbackStore
from autonomous.orbit_scheduler import (
    CatalogSource,
    CRID_L2_GCOV_PROVISIONAL,
    CRID_L2_GCOV_VALIDATED,
    CRID_S_GCOV,
    NISAR_LATENCY_HOURS_MAX,
    NISAR_LATENCY_HOURS_MIN,
    OrbitScheduler,
    PollResult,
    StaticCatalogSource,
    TEMPO_LABEL,
    TrackedFrame,
)

logger = logging.getLogger("aegis.api")

GEOJSON_POINT = "Point"
GEOJSON_POLYGON = "Polygon"

GDOP_HIGH = "HIGH_GDOP_CROSS_ORBIT"
GDOP_LOW = "LOW_GDOP_SINGLE_ORBIT"
POOR_GEOMETRY_BADGE = "POOR_GEOMETRY_GDOP"
LOW_CROSSING_ANGLE_DEG = 20.0  # spec §0.2: below this, widen + badge

PENDING_CONFIRMATION = "PENDING_CONFIRMATION"
CONFIRMED = "CONFIRMED"

PHASE_ACTIVE_EARTHWORK = "ACTIVE_EARTHWORK"
PHASE_HARDENED_RELOCK = "HARDENED_RELOCK"
PHASE_PERSISTENT_ANOMALY = "PERSISTENT_ANOMALY"


class NonFiniteJSONError(ValueError):
    """Raised when a non-finite float would leak into JSON (spec §0.1)."""


# ---------------------------------------------------------------------------
# Pydantic response models — strict: no NaN/Infinity can pass (allow_inf_nan=False)
# ---------------------------------------------------------------------------
class _StrictModel(BaseModel):
    model_config = ConfigDict(
        allow_inf_nan=False,   # pydantic must REJECT non-finite floats
        extra="forbid",
    )


class LoopHealthComponent(_StrictModel):
    state: Literal["healthy", "degraded", "failed"]
    detail: str = ""
    metrics: dict[str, float] = Field(default_factory=dict)


class GeoJSONPosition(_StrictModel):
    """Single [lon, lat] position — reject non-finite coordinates."""

    lon: float
    lat: float

    @field_validator("lon", "lat", mode="after")
    @classmethod
    def _must_be_finite(cls, v: float) -> float:
        if isinstance(v, float) and not math.isfinite(v):
            raise ValueError(f"non-finite coordinate: {v!r}")
        return v


class GeoJSONGeometry(_StrictModel):
    type: Literal["Point", "Polygon"]
    coordinates: Any  # validated structurally below

    @field_validator("coordinates", mode="after")
    @classmethod
    def _coords_finite(cls, v: Any) -> Any:
        def _walk(node: Any, path: str = "$") -> None:
            if isinstance(node, float):
                if not math.isfinite(node):
                    raise ValueError(f"non-finite coordinate at {path}: {node!r}")
            elif isinstance(node, dict):
                for k, sub in node.items():
                    _walk(sub, f"{path}.{k}")
            elif isinstance(node, (list, tuple)):
                for i, sub in enumerate(node):
                    _walk(sub, f"{path}[{i}]")

        _walk(v)
        if v is None:
            raise ValueError("coordinates must not be null")
        return v


class GeoJSONFeature(_StrictModel):
    """One GeoJSON feature with MANDATORY provenance (spec §4.2.4)."""

    type: Literal["Feature"]
    geometry: GeoJSONGeometry
    properties: dict[str, Any]
    id: str | None = None

    @field_validator("properties", mode="after")
    @classmethod
    def _provenance_required(cls, v: dict[str, Any]) -> dict[str, Any]:
        missing = [k for k in _REQUIRED_PROVENANCE_KEYS if k not in v]
        if missing:
            raise ValueError(f"feature missing provenance keys: {missing}")

        def _walk(node: Any, path: str = "$") -> None:
            if isinstance(node, float):
                if not math.isfinite(node):
                    raise ValueError(f"non-finite value at {path}: {node!r}")
            elif isinstance(node, dict):
                for k, sub in node.items():
                    _walk(sub, f"{path}.{k}")
            elif isinstance(node, (list, tuple)):
                for i, sub in enumerate(node):
                    _walk(sub, f"{path}[{i}]")

        _walk(v)
        return v


class GeoJSONFeatureCollection(_StrictModel):
    """RFC-7946 FeatureCollection — strict model (spec §4.1 Sprint 4)."""

    type: Literal["FeatureCollection"]
    features: list[GeoJSONFeature]
    properties: dict[str, Any] = Field(default_factory=dict)

    @field_validator("properties", mode="after")
    @classmethod
    def _props_finite(cls, v: dict[str, Any]) -> dict[str, Any]:
        def _walk(node: Any, path: str = "$") -> None:
            if isinstance(node, float):
                if not math.isfinite(node):
                    raise ValueError(f"non-finite value at {path}: {node!r}")
            elif isinstance(node, dict):
                for k, sub in node.items():
                    _walk(sub, f"{path}.{k}")
            elif isinstance(node, (list, tuple)):
                for i, sub in enumerate(node):
                    _walk(sub, f"{path}[{i}]")

        _walk(v)
        return v


class LoopHealth(_StrictModel):
    overall: Literal["healthy", "degraded", "failed"]
    tempo_label: str = TEMPO_LABEL
    nisar_latency_hours: str = f"{NISAR_LATENCY_HOURS_MIN}-{NISAR_LATENCY_HOURS_MAX}"
    scheduler: LoopHealthComponent
    watchdog: LoopHealthComponent
    store: LoopHealthComponent
    counts: dict[str, float] = Field(default_factory=dict)


class ErrorResponse(_StrictModel):
    error: str
    detail: str
    type: str = "structured_error"


# ---------------------------------------------------------------------------
# Finite-guard serializer
# ---------------------------------------------------------------------------
def assert_all_finite(obj: Any, path: str = "$") -> None:
    """Recursively verify a JSON-ready tree contains no NaN/Inf (spec §0.1).

    Raises NonFiniteJSONError naming the offending path so the caller can
    turn the leak into a clean structured 500 instead of corrupt JSON.
    Floats are checked with math.isfinite; strings (including "NaN") are
    valid JSON and left alone.
    """
    if isinstance(obj, float):
        if not math.isfinite(obj):
            # Name the blocked family (json cannot encode nan/inf) in
            # lowercase: the structured-500 body must itself stay free of
            # the literal "NaN"/"Infinity" tokens (spec §0.1 guardrail).
            raise NonFiniteJSONError(
                f"non-finite float blocked before JSON serialization "
                f"(json cannot encode nan/inf) at {path}: {obj!r}"
            )
    elif isinstance(obj, dict):
        for k, v in obj.items():
            assert_all_finite(v, f"{path}.{k}")
    elif isinstance(obj, (list, tuple)):
        for i, v in enumerate(obj):
            assert_all_finite(v, f"{path}[{i}]")


def finite_json_dumps(obj: Any, **kwargs: Any) -> str:
    """json.dumps that refuses non-finite floats anywhere in the tree."""
    assert_all_finite(obj)
    return json.dumps(obj, allow_nan=False, **kwargs)


# ---------------------------------------------------------------------------
# Engine data model
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class BearingLine:
    """One measured Line of Bearing (LoB) from one pass."""

    origin_lon: float
    origin_lat: float
    azimuth_deg: float          # bearing of LoB vector (deg, compass)
    sigma_deg: float            # angular uncertainty (1-sigma)
    granule_id: str
    crid: str
    instrument: str = "L_BAND"  # "L_BAND" | "S_BAND"


@dataclass(frozen=True)
class RfEllipseRecord:
    """A solved RF fix with its honest 95% covariance ellipse.

    All numeric fields are produced by the bearing solver upstream
    (weighted least squares + eigen-decomposition, spec §2.2); this layer
    only renders them. `a95_km`/`b95_km` are the 95% semi-axes and MUST
    already be the widened values when theta_cross < 20 deg (LOW_GDOP fix
    uses the full 95% major axis per spec §2.2.3).
    """

    ellipse_id: str
    lon: float
    lat: float
    a95_km: float
    b95_km: float
    orientation_deg: float          # major-axis heading (deg from north)
    cep50_km: float
    theta_cross_deg: float
    gdop_status: str                 # HIGH_GDOP_CROSS_ORBIT | LOW_GDOP_SINGLE_ORBIT
    emitter_band: str                # "L_BAND" | "S_BAND" | "WIDEBAND"
    bearings: tuple[BearingLine, ...]
    granule_ids: tuple[str, ...]
    crid_l: str
    crid_s: str
    beta_fitted: float
    pipeline_latency_hours: float
    vertices: tuple[tuple[float, float], ...] = ()   # pre-computed ring (lon,lat)


@dataclass(frozen=True)
class PadCueRecord:
    """A Channel-2 FOPEN pad cluster + its Channel-3 coupling result."""

    cue_id: str
    lon: float
    lat: float
    pad_area_m2: float
    z_struct: float
    z_div: float
    phase_state: str                 # ACTIVE_EARTHWORK | HARDENED_RELOCK | ...
    cycle_count: int                 # 1 = first cycle of observation
    ellipse_id: str | None           # coupled RF ellipse (None = uncoupled)
    d_mahalanobis: float | None
    w_rf: float                      # 0.0 when uncoupled
    p_joint: float                   # 0.0 when uncoupled
    compression_ratio: float | None  # ellipse_area / pad_area
    coupling_status: str             # RF_LOCKED_PAD | UNCOUPLED_FOPEN_ONLY
    gdop_status: str | None          # inherited from ellipse when coupled
    track: int
    frame: int
    orbit_direction: str
    granule_ids: tuple[str, ...]
    crid_l: str
    crid_s: str
    beta_fitted: float
    crossing_angle_deg: float | None
    pipeline_latency_hours: float


class GitShaProvider(Protocol):
    def __call__(self) -> str: ...


def default_git_sha_provider() -> str:
    """engine_git_sha source: env AEGIS_GIT_SHA, else "dev"."""
    return os.environ.get("AEGIS_GIT_SHA", "dev")


class AegisEngine:
    """Holds all runtime state for the API (everything injectable)."""

    def __init__(
        self,
        ellipses: list[RfEllipseRecord],
        cues: list[PadCueRecord],
        scheduler: OrbitScheduler | None,
        watchdog: DriftWatchdog | None,
        store: FeedbackStore | None,
        git_sha_provider: GitShaProvider = default_git_sha_provider,
    ) -> None:
        self.ellipses = list(ellipses)
        self.cues = list(cues)
        self.scheduler = scheduler
        self.watchdog = watchdog
        self.store = store
        self.git_sha_provider = git_sha_provider
        self.bad_emit_paths: set[str] = set()  # test hook: see `emit_injection`

    def git_sha(self) -> str:
        return str(self.git_sha_provider())

    def emit_injection(self, route: str) -> None:
        """TEST-ONLY hook: mark a route to leak a NaN on next request.

        This exists to PROVE the serialization guard fires (spec §4.1 Sprint 4:
        "zero NaN/Infinity JSON serialization bugs"). It never touches real
        response computation paths.
        """
        self.bad_emit_paths.add(route)

    def _maybe_inject_nonfinite(self, route: str) -> dict[str, Any] | None:
        """Return a poisoned FEATURE dict if injection is armed for `route`.

        Test-only hook (spec §4.1 Sprint 4 proof 4): a complete, otherwise
        valid GeoJSON feature carrying a non-finite float deep in its
        properties. It flows through the normal build/validate/serialize
        pipeline so the guard is exercised end-to-end.
        """
        if route not in self.bad_emit_paths:
            return None
        return {
            "type": "Feature",
            "geometry": {"type": GEOJSON_POINT, "coordinates": [48.5, 30.4]},
            "id": "INJECTED-NAN-CHECK",
            "properties": {
                "feature_type": "RF_ELLIPSE_95",
                "ellipse_id": "INJECTED-NAN-CHECK",
                "gdop_status": GDOP_HIGH,
                "theta_cross_deg": 45.0,
                "a95_km": float("inf"),
                "b95_km": 1.0,
                "cep50_km": float("nan"),
                "orientation_deg": 0.0,
                "emitter_band": "L_BAND",
                "coupling_status": "RF_LOCKED_PAD",
                "alert_status": CONFIRMED,
                "p_joint": float("nan"),
                "warning_badges": [],
                "granule_ids": ["NISAR_TEST_NAN_CHECK"],
                "crid_l": CRID_L2_GCOV_VALIDATED,
                "crid_s": CRID_S_GCOV,
                "beta_fitted": 0.0,
                "crossing_angle_deg": 45.0,
                "engine_git_sha": "test",
                "pipeline_latency_hours": 48.0,
            },
        }


# ---------------------------------------------------------------------------
# Provenance + HITL + GeoJSON rendering
# ---------------------------------------------------------------------------
_REQUIRED_PROVENANCE_KEYS = (
    "granule_ids",
    "crid_l",
    "crid_s",
    "beta_fitted",
    "crossing_angle_deg",
    "engine_git_sha",
    "pipeline_latency_hours",
)


def provenance_block(
    granule_ids: Iterable[str],
    crid_l: str,
    crid_s: str,
    beta_fitted: float,
    crossing_angle_deg: float | None,
    latency_hours: float,
    git_sha: str,
) -> dict[str, Any]:
    """Build the immutable provenance dict (spec §4.2.4).

    Raises NonFiniteJSONError immediately if any provenance float is
    non-finite — provenance is court-grade, so bad values are refused
    at construction, never rounded or clamped.
    """
    ids = sorted(set(granule_ids))
    block = {
        "granule_ids": ids,
        "crid_l": crid_l,
        "crid_s": crid_s,
        "beta_fitted": float(beta_fitted),
        "crossing_angle_deg": (
            None if crossing_angle_deg is None else float(crossing_angle_deg)
        ),
        "engine_git_sha": str(git_sha),
        "pipeline_latency_hours": float(latency_hours),
    }
    for v in (block["beta_fitted"], block["pipeline_latency_hours"]):
        if v is not None and not math.isfinite(v):
            raise NonFiniteJSONError(f"non-finite provenance value: {v!r}")
    if block["crossing_angle_deg"] is not None and not math.isfinite(
        block["crossing_angle_deg"]
    ):
        raise NonFiniteJSONError("non-finite crossing_angle_deg")
    return block


def hold_reason_for_cue(
    cue: PadCueRecord,
) -> str | None:
    """HITL hold reason (spec §4.2.3) or None when the alert may release.

    A cue is held PENDING_CONFIRMATION when its coupled RF fix is
    LOW_GDOP_SINGLE_ORBIT, or when phaseState == ACTIVE_EARTHWORK on its
    FIRST observed cycle. HARDENED_RELOCK and multi-cycle earthworks are
    persistent signals and release normally.
    """
    if cue.gdop_status == GDOP_LOW:
        return GDOP_LOW
    if cue.cycle_count <= 1 and cue.phase_state == PHASE_ACTIVE_EARTHWORK:
        return "FIRST_CYCLE_ACTIVE_EARTHWORK"
    return None


def ellipse_ring(record: RfEllipseRecord | dict[str, Any]) -> list[list[float]]:
    """RFC-7946 polygon ring (closed, lon/lat) for a 95% covariance ellipse.

    The ring is computed deterministically from the (already widened, if
    needed) a95/b95 semi-axes and orientation; km -> deg conversions use
    the local-length honest approximation (deg_lon scaled by cos(lat)).
    64 vertices + closing point. Angles outside [-90, 90] lat are clipped
    and a winding note is added by the caller if that ever happens (it
    cannot for operational ellipses <= a few km).
    """
    if isinstance(record, dict):
        lon = record["lon"]; lat = record["lat"]
        a = record["a95_km"]; b = record["b95_km"]
        orient = record["orientation_deg"]
    else:
        lon = record.lon; lat = record.lat
        a = record.a95_km; b = record.b95_km
        orient = record.orientation_deg
    theta = math.radians(orient)
    deg_lat = 1.0 / 111.32  # km per deg latitude (spherical approx)
    coslat = max(math.cos(math.radians(lat)), 1e-6)
    deg_lon = 1.0 / (111.32 * coslat)
    ring: list[list[float]] = []
    n = 64
    for i in range(n + 1):
        t = 2.0 * math.pi * i / n
        # local ENU offsets (km), rotated by orientation (deg from north)
        e = a * math.sin(t)
        n_off = b * math.cos(t)
        x = e * math.cos(theta) - n_off * math.sin(theta) * 0.0
        # orientation rotates within the tangent plane: standard rotation
        # mapping (east, north) -> (east', north')
        east = e * math.cos(theta) + n_off * math.sin(theta)
        north = -e * math.sin(theta) + n_off * math.cos(theta)
        plat = lat + north * deg_lat
        plon = lon + east * deg_lon
        plat = max(-90.0, min(90.0, plat))
        ring.append([round(plon, 6), round(plat, 6)])
    if ring[0] != ring[-1]:
        ring.append(ring[0])
    # RFC-7946: ring must have >= 4 positions and be closed
    if len(ring) < 4:
        raise NonFiniteJSONError("ellipse ring degenerate; refusing to emit")
    return ring


def build_ellipse_feature(engine: AegisEngine, record: RfEllipseRecord) -> dict[str, Any]:
    """GeoJSON Feature for one RF ellipse, provenance embedded (§4.2.4)."""
    prov = provenance_block(
        record.granule_ids,
        record.crid_l,
        record.crid_s,
        record.beta_fitted,
        record.theta_cross_deg,
        record.pipeline_latency_hours,
        engine.git_sha(),
    )
    props: dict[str, Any] = {
        "feature_type": "RF_ELLIPSE_95",
        "ellipse_id": record.ellipse_id,
        "gdop_status": record.gdop_status,
        "theta_cross_deg": prov["crossing_angle_deg"],
        "a95_km": record.a95_km,
        "b95_km": record.b95_km,
        "cep50_km": record.cep50_km,
        "orientation_deg": record.orientation_deg,
        "emitter_band": record.emitter_band,
        "latency_note": (
            f"standard L1/L2 latency {NISAR_LATENCY_HOURS_MIN}-{NISAR_LATENCY_HOURS_MAX} h"
        ),
    }
    # Geometry honesty (spec §0.2): theta_cross < 20 deg -> explicit badge.
    # LOW_GDOP_SINGLE_ORBIT fixes carry the badge regardless because their
    # expected 4-8 km error is a geometric limitation, not a hidden one.
    badges: list[str] = []
    if record.theta_cross_deg < LOW_CROSSING_ANGLE_DEG:
        badges.append(POOR_GEOMETRY_BADGE)
    if record.gdop_status == GDOP_LOW and POOR_GEOMETRY_BADGE not in badges:
        badges.append(POOR_GEOMETRY_BADGE)
    props["warning_badges"] = badges
    props.update(prov)
    ring = (
        [list(v) for v in record.vertices]
        if record.vertices
        else ellipse_ring(record)
    )
    feature = {
        "type": "Feature",
        "geometry": {
            "type": GEOJSON_POLYGON,
            "coordinates": [ring],
        },
        "properties": props,
        "id": record.ellipse_id,
    }
    # Serialize through the finite guard — raises on any NaN/Inf leak.
    assert_all_finite(feature)
    return feature


def build_cue_feature(engine: AegisEngine, cue: PadCueRecord) -> dict[str, Any]:
    """GeoJSON Feature for one coupled (or uncoupled) FOPEN pad cue."""
    prov = provenance_block(
        cue.granule_ids,
        cue.crid_l,
        cue.crid_s,
        cue.beta_fitted,
        cue.crossing_angle_deg,
        cue.pipeline_latency_hours,
        engine.git_sha(),
    )
    hold = hold_reason_for_cue(cue)
    alert_status = PENDING_CONFIRMATION if hold else CONFIRMED
    badges: list[str] = []
    if cue.coupling_status == "RF_LOCKED_PAD" and cue.gdop_status == GDOP_LOW:
        badges.append(POOR_GEOMETRY_BADGE)
    if (
        cue.coupling_status == "RF_LOCKED_PAD"
        and cue.crossing_angle_deg is not None
        and cue.crossing_angle_deg < LOW_CROSSING_ANGLE_DEG
    ):
        if POOR_GEOMETRY_BADGE not in badges:
            badges.append(POOR_GEOMETRY_BADGE)
    # Compression ratio (spec §2.4.5): ellipse 95% area / pad area. Computed
    # from the coupled ellipse geometry when the cue is locked; None when
    # uncoupled (no ellipse to compress from — never a fabricated number).
    compression = cue.compression_ratio
    if (
        compression is None
        and cue.coupling_status == "RF_LOCKED_PAD"
        and cue.ellipse_id is not None
    ):
        ell = next(
            (e for e in engine.ellipses if e.ellipse_id == cue.ellipse_id), None
        )
        if ell is not None:
            ellipse_area_m2 = math.pi * ell.a95_km * 1000.0 * ell.b95_km * 1000.0
            compression = ellipse_area_m2 / cue.pad_area_m2
    props: dict[str, Any] = {
        "feature_type": "COUPLED_CUE" if cue.coupling_status == "RF_LOCKED_PAD"
        else "FOPEN_CUE",
        "cue_id": cue.cue_id,
        "coupling_status": cue.coupling_status,
        "alert_status": alert_status,
        "hold_reason": hold,
        "phase_state": cue.phase_state,
        "cycle_count": cue.cycle_count,
        "p_joint": cue.p_joint,
        "w_rf": cue.w_rf,
        "d_mahalanobis": cue.d_mahalanobis,
        "compression_ratio": compression,
        "pad_area_m2": cue.pad_area_m2,
        "z_struct": cue.z_struct,
        "z_div": cue.z_div,
        "track": cue.track,
        "frame": cue.frame,
        "orbit_direction": cue.orbit_direction,
        "gdop_status": cue.gdop_status,
        "warning_badges": badges,
        "latency_note": (
            f"standard L1/L2 latency {NISAR_LATENCY_HOURS_MIN}-{NISAR_LATENCY_HOURS_MAX} h"
        ),
    }
    props.update(prov)
    feature = {
        "type": "Feature",
        "geometry": {
            "type": GEOJSON_POINT,
            "coordinates": [round(cue.lon, 6), round(cue.lat, 6)],
        },
        "properties": props,
        "id": cue.cue_id,
    }
    assert_all_finite(feature)
    return feature


def build_feature_collection(
    features: list[dict[str, Any]],
    extra_top_level: dict[str, Any] | None = None,
) -> dict[str, Any]:
    fc = {
        "type": "FeatureCollection",
        "features": features,
        "properties": {
            "tempo_label": TEMPO_LABEL,
            "gis_format": "RFC-7946 GeoJSON",
            **(extra_top_level or {}),
        },
    }
    assert_all_finite(fc)
    return fc


# ---------------------------------------------------------------------------
# Loop health (honest: degraded states reported, never hidden — spec §0.1)
# ---------------------------------------------------------------------------
def _scheduler_health(engine: AegisEngine) -> LoopHealthComponent:
    sched = engine.scheduler
    if sched is None:
        return LoopHealthComponent(
            state="failed", detail="scheduler not configured for this runtime"
        )
    last: PollResult | None = sched.last_poll
    n_tracked = len(sched.frames)
    if last is None:
        return LoopHealthComponent(
            state="degraded",
            detail="scheduler configured but never polled",
            metrics={"tracked_frames": float(n_tracked), "poll_errors": 0.0},
        )
    if not last.healthy:
        state = "failed" if not last.catalog_ok else "degraded"
        detail = (
            "catalog unreachable or erroring: "
            + "; ".join(last.errors[:3])
            + ("" if last.catalog_ok else " (catalog down)")
        )
        return LoopHealthComponent(
            state=state,
            detail=detail,
            metrics={
                "tracked_frames": float(n_tracked),
                "poll_errors": float(len(last.errors)),
                "accepted_last_poll": float(len(last.accepted)),
                "fenced_last_poll": float(len(last.fenced_crid_mismatch)),
                "baseline_resets_last_poll": float(len(last.baseline_resets)),
            },
        )
    return LoopHealthComponent(
        state="healthy",
        detail=f"last poll accepted {len(last.accepted)} granule(s), "
        f"fenced {len(last.fenced_crid_mismatch)} CRID mismatch(es)",
        metrics={
            "tracked_frames": float(n_tracked),
            "poll_errors": 0.0,
            "accepted_last_poll": float(len(last.accepted)),
            "fenced_last_poll": float(len(last.fenced_crid_mismatch)),
            "baseline_resets_last_poll": float(len(last.baseline_resets)),
        },
    )


def _watchdog_health(engine: AegisEngine) -> LoopHealthComponent:
    wd = engine.watchdog
    if wd is None:
        return LoopHealthComponent(
            state="failed", detail="watchdog not configured for this runtime"
        )
    # Sum over the quarantine LISTS (.values()) — iterating the dict itself
    # would sum the LENGTHS of the 'track:frame:direction' KEY strings and
    # inflate quarantined_frames (honest count is a §0.1 requirement).
    n_quarantine = sum(len(v) for v in wd.quarantine_log_all().values())
    # Degraded = frames currently quarantined (audit working, pipeline
    # has frames it refuses to fuse — reported honestly, not hidden).
    state = "degraded" if n_quarantine > 0 else "healthy"
    detail = (
        f"{n_quarantine} frame candidate(s) quarantined; baseline(s) protected"
        if n_quarantine > 0
        else "no frames quarantined; all audits passed"
    )
    return LoopHealthComponent(
        state=state,
        detail=detail,
        metrics={"quarantined_frames": float(n_quarantine)},
    )


def _store_health(engine: AegisEngine) -> LoopHealthComponent:
    st = engine.store
    if st is None:
        return LoopHealthComponent(
            state="failed", detail="feedback store not configured for this runtime"
        )
    if not st.healthy():
        return LoopHealthComponent(state="failed", detail="store read/write failed")
    summary = st.far_summary()
    return LoopHealthComponent(
        state="healthy",
        detail="sqlite feedback store responsive",
        metrics={
            "tracks_in_ledger": float(len(st.list_tracks())),
            "alerts_recorded": float(len(st.list_alerts())),
            **summary,
        },
    )


def _overall(states: list[str]) -> str:
    if any(s == "failed" for s in states):
        return "failed"
    if any(s == "degraded" for s in states):
        return "degraded"
    return "healthy"


# ---------------------------------------------------------------------------
# App factory
# ---------------------------------------------------------------------------
def create_app(engine: AegisEngine) -> FastAPI:
    """Build the FastAPI app bound to a fully-injected engine."""

    app = FastAPI(
        title="AEGIS-SAR v3.0 Loop B Runtime API",
        version="3.0.0",
        description=(
            "Autonomous RF-to-20m-Pad discovery runtime. Operational tempo: "
            "STRATEGIC PATTERN-OF-LIFE / EOB. NISAR standard L1/L2 latency "
            "36-72 h. This API never hides geometric uncertainty or "
            "subsystem degradation."
        ),
    )
    app.state.engine = engine

    @app.exception_handler(NonFiniteJSONError)
    async def _nonfinite_handler(request: Request, exc: NonFiniteJSONError):
        # Structured 500, never corrupt JSON with NaN/Infinity (spec §0.1).
        payload = ErrorResponse(
            error="NON_FINITE_JSON_BLOCKED",
            detail=str(exc),
        )
        return JSONResponse(status_code=500, content=payload.model_dump())

    @app.exception_handler(Exception)
    async def _unhandled_handler(request: Request, exc: Exception):
        logger.exception("unhandled error on %s %s", request.method, request.url.path)
        payload = ErrorResponse(
            error="INTERNAL_ERROR",
            detail=f"{type(exc).__name__}: {exc}",
        )
        return JSONResponse(status_code=500, content=payload.model_dump())

    def _validated(response_model: type[_StrictModel], data: dict[str, Any]) -> dict[str, Any]:
        """Validate through a strict Pydantic model; re-raise as JSON-ready."""
        try:
            m = response_model.model_validate(data)
            tree = m.model_dump(mode="json")
        except ValidationError as exc:
            # Validation failures themselves get reported as structured 500s
            # (e.g. a NaN slipped past construction — must not leak).
            raise NonFiniteJSONError(f"model validation failed: {exc}") from exc
        # Final serializer guard: refuse NaN/Inf at the byte boundary.
        finite_json_dumps(tree)
        return tree

    @app.get("/v3/rf-ellipses")
    async def rf_ellipses() -> JSONResponse:
        poisoned = engine._maybe_inject_nonfinite("/v3/rf-ellipses")
        engine.bad_emit_paths.discard("/v3/rf-ellipses")
        features: list[dict[str, Any]] = []
        for rec in engine.ellipses:
            features.append(build_ellipse_feature(engine, rec))
        if poisoned is not None:
            # Route the poisoned record through the normal builders so the
            # guard is exercised end-to-end (spec §4.1 Sprint 4 proof (4)).
            features = [poisoned]
        fc = build_feature_collection(
            features,
            {"n_ellipses": float(len(features))},
        )
        engine.bad_emit_paths.discard("/v3/rf-ellipses")
        # Strict Pydantic validation + finite-guard serializer; any non-finite
        # leak raises NonFiniteJSONError -> structured 500, never corrupt JSON.
        tree = _validated(GeoJSONFeatureCollection, fc)
        body = finite_json_dumps(tree)
        return JSONResponse(content=json.loads(body))

    @app.get("/v3/coupled-cues")
    async def coupled_cues() -> JSONResponse:
        poisoned = engine._maybe_inject_nonfinite("/v3/coupled-cues")
        engine.bad_emit_paths.discard("/v3/coupled-cues")
        features: list[dict[str, Any]] = []
        for cue in engine.cues:
            features.append(build_cue_feature(engine, cue))
        if poisoned is not None:
            features = [poisoned]
        n_locked = sum(
            1 for f in features
            if f["properties"].get("coupling_status") == "RF_LOCKED_PAD"
        )
        n_pending = sum(
            1 for f in features
            if f["properties"].get("alert_status") == PENDING_CONFIRMATION
        )
        fc = build_feature_collection(
            features,
            {
                "n_cues": float(len(features)),
                "n_rf_locked": float(n_locked),
                "n_pending_confirmation": float(n_pending),
            },
        )
        engine.bad_emit_paths.discard("/v3/coupled-cues")
        tree = _validated(GeoJSONFeatureCollection, fc)
        body = finite_json_dumps(tree)
        return JSONResponse(content=json.loads(body))

    @app.get("/v3/loop-health")
    async def loop_health() -> dict[str, Any]:
        sched = _scheduler_health(engine)
        wd = _watchdog_health(engine)
        st = _store_health(engine)
        health = LoopHealth(
            overall=_overall([sched.state, wd.state, st.state]),
            scheduler=sched,
            watchdog=wd,
            store=st,
            counts={
                "rf_ellipses_loaded": float(len(engine.ellipses)),
                "cues_loaded": float(len(engine.cues)),
            },
        )
        tree = health.model_dump(mode="json")
        finite_json_dumps(tree)
        return tree

    return app


def _module_smoke() -> None:  # pragma: no cover - import-time self check
    """Import guard: routes reference only symbols defined in this module."""
    assert callable(create_app)


app: FastAPI | None = None  # deferred: production entrypoint builds via create_app


__all__ = [
    "AegisEngine",
    "BearingLine",
    "CONFIRMED",
    "ErrorResponse",
    "GDOP_HIGH",
    "GDOP_LOW",
    "GEOJSON_POINT",
    "GEOJSON_POLYGON",
    "GitShaProvider",
    "LoopHealth",
    "LoopHealthComponent",
    "NonFiniteJSONError",
    "PHASE_ACTIVE_EARTHWORK",
    "PHASE_HARDENED_RELOCK",
    "PHASE_PERSISTENT_ANOMALY",
    "POOR_GEOMETRY_BADGE",
    "PENDING_CONFIRMATION",
    "PadCueRecord",
    "RfEllipseRecord",
    "assert_all_finite",
    "build_cue_feature",
    "build_ellipse_feature",
    "build_feature_collection",
    "create_app",
    "default_git_sha_provider",
    "ellipse_ring",
    "finite_json_dumps",
    "GeoJSONFeature",
    "GeoJSONFeatureCollection",
    "GeoJSONGeometry",
    "GeoJSONPosition",
    "hold_reason_for_cue",
    "provenance_block",
]
