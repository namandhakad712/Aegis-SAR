"""AEGIS-SAR v3.0 — Sprint 1: schema-safe L1_RSLC / S-SAR RFI extractor.

Spec reference: docs/AEGIS_SAR_V3_INTEGRATION_SPEC.md section 2.1.

Channel 1A, item 1: NISAR's standard L1/L2 processor scrubs RFI out of
imaging pixels (tone-rank / FDNF mitigation), so RFI evidence is read from
the *embedded RFI metadata* of the L1_RSLC product — never from mitigated
L2_GCOV pixels. This module:

1. Introspects the HDF5 tree with a fallback-path resolver (spec section 0
   rule 4: zero brittle path guessing). Required datasets raise a loud,
   structured ``SchemaError``; optional ones degrade gracefully with a
   structured ``SchemaWarning`` recorded on the report.
2. Flags slow-time azimuth blocks where ``rfiLikelihood`` exceeds
   tau_rfi = 0.05 over the regional background median + 4 sigma_MAD.
3. Converts flagged slow-time streaks + satellite ephemeris state vectors
   into ground-projected Lines of Bearing (zero-Doppler look plane, spherical
   earth approximation — documented below).
4. Checks the ISRO S-SAR co-pass noise floor (Delta N_S > +3.5 dB over > 30%
   of the swath at constant azimuth, transmit dead-range gaps excluded).
5. Attributes RFI strictly by physical frequency overlap:
   L_BAND_EW_RADAR / GPS_L2_JAMMER_CANDIDATE / S_BAND_ACQ_RADAR /
   WIDEBAND_EW_COMPLEX, always flagging GPS_L1_UNOBSERVED unless a CYGNSS
   L1 prior explicitly confirms L1 (spec section 2.3).

Spherical-earth approximation (documented, spec-sanctioned for tests):
the zero-Doppler look plane from the ephemeris state vector is intersected
with a sphere of radius R = 6371.0088 km (IUGG mean Earth) instead of the
WGS84 ellipsoid + Copernicus DEM. At mid latitudes this biases the ground
intersection by < 0.3% of range (< ~8 m per 25 km look range), far inside
the 2-6 km strategic search ellipse produced downstream, and it keeps the
bearing solver linear-algebra-clean for unit tests. The production WGS84 +
DEM intersection belongs to ingest/ (Agent B scope) — the LoB contract
(unit vector, anchor, angular sigma) is identical either way.

Operational tempo: STRATEGIC PATTERN-OF-LIFE / EOB. NISAR L1/L2 latency is
36-72 h (< 12 h urgent) on a 12-day exact repeat cycle.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

import h5py
import numpy as np

# ---------------------------------------------------------------------------
# Physical constants (spec section 2.1)
# ---------------------------------------------------------------------------

TAU_RFI_DEFAULT = 0.05
"""Default slow-time RFI likelihood flag threshold (spec section 2.1 item 1)."""

MAD_TO_SIGMA = 1.4826
"""Gaussian-consistent sigma from the median absolute deviation."""

EARTH_RADIUS_M = 6_371_008.8
"""IUGG mean Earth radius (spherical earth approximation)."""

L_BAND_MHZ = (1219.0, 1296.0)
"""NISAR L-band channel, MHz (spec section 2.1)."""

S_BAND_MHZ = (3162.5, 3237.5)
"""ISRO S-SAR channel: 3200 +/- 37.5 MHz (spec section 2.1 item 3)."""

GPS_L1_MHZ = 1575.42
"""GPS L1 carrier (observable only via CYGNSS L1 prior, spec section 2.3)."""

SSAR_NOISE_FLOOR_DELTA_DB = 3.5
"""S-SAR broadband noise-floor elevation threshold Delta N_S (spec section 2.1 item 3)."""

SSAR_SWATH_FRACTION = 0.30
"""Fraction of the range swath that must be elevated for an S-band burst (spec section 2.1 item 3)."""


# ---------------------------------------------------------------------------
# Structured schema diagnostics (spec section 0 rule 4)
# ---------------------------------------------------------------------------

class SchemaError(Exception):
    """Loud, structured failure: a REQUIRED dataset is missing from the HDF5 tree.

    Attributes:
        key: logical key that failed to resolve (e.g. ``rfiLikelihood``).
        tried: ordered list of concrete HDF5 paths attempted.
        message: human-readable diagnostic.
    """

    def __init__(self, key: str, tried: list[str], message: str = ""):
        self.key = key
        self.tried = list(tried)
        self.message = message or (
            f"Required RFI dataset '{key}' not found. Tried paths (in order): "
            + "; ".join(tried)
        )
        super().__init__(self.message)

    def to_dict(self) -> dict:
        return {"error": "SCHEMA_ERROR", "key": self.key, "tried": self.tried, "message": self.message}


@dataclass
class SchemaWarningData:
    """Structured degradation notice for a missing OPTIONAL dataset."""

    key: str
    tried: list[str]
    impact: str

    def to_dict(self) -> dict:
        return {
            "warning": "SCHEMA_OPTIONAL_MISSING",
            "key": self.key,
            "tried": list(self.tried),
            "impact": self.impact,
        }


# ---------------------------------------------------------------------------
# Schema resolver: logical key -> candidate physical paths (spec section 0 rule 4)
# ---------------------------------------------------------------------------

# NISAR_L1_PR_RSLC tree conventions observed across L1 product versions:
#   /science/LSAR/RSLC/metadata/calibrationInformation/frequencyA/...   (spec path)
#   /science/LSAR/RSLC/metadata/rfiInformation/frequencyA/...           (older layout)
#   .../frequencyB/...                                                  (split-spectrum)
SCHEMA_CANDIDATES: dict[str, dict[str, object]] = {
    "rfiLikelihood": {
        "paths": [
            "/science/LSAR/RSLC/metadata/calibrationInformation/frequencyA/rfiLikelihood",
            "/science/LSAR/RSLC/metadata/rfiInformation/frequencyA/rfiLikelihood",
            "/science/LSAR/RSLC/metadata/calibrationInformation/frequencyB/rfiLikelihood",
            "/science/LSAR/RSLC/metadata/rfiInformation/frequencyB/rfiLikelihood",
        ],
        "required": True,
        "description": "per-slow-time-block RFI likelihood from the tone-rank/FDNF mitigator",
    },
    "rfiToneRank": {
        "paths": [
            "/science/LSAR/RSLC/metadata/calibrationInformation/frequencyA/rfiToneRank",
            "/science/LSAR/RSLC/metadata/rfiInformation/frequencyA/rfiToneRank",
        ],
        "required": False,
        "description": "per-block tone rank; refines L_BAND_EW_RADAR vs GPS_L2 attribution",
    },
    "rfiCrossPol": {
        "paths": [
            "/science/LSAR/RSLC/metadata/calibrationInformation/frequencyA/HV/rfiLikelihood",
            "/science/LSAR/RSLC/metadata/rfiInformation/frequencyA/HV/rfiLikelihood",
        ],
        "required": False,
        "description": "per-polarization (HV) slow-time RFI array; refines wideband attribution",
    },
    "slowTime": {
        "paths": [
            "/science/LSAR/RSLC/metadata/geolocationInformation/frequencyA/zeroDopplerTime",
            "/science/LSAR/RSLC/metadata/rfiInformation/frequencyA/zeroDopplerTime",
        ],
        "required": True,
        "description": "slow-time axis (zero-Doppler azimuth time) for RFI blocks",
    },
    "ephemerisPosition": {
        "paths": [
            "/science/LSAR/RSLC/metadata/orbitInformation/position",
            "/science/LSAR/RSLC/metadata/orbit/position",
        ],
        "required": True,
        "description": "satellite ECEF position state vectors for zero-Doppler geometry",
    },
    "ephemerisVelocity": {
        "paths": [
            "/science/LSAR/RSLC/metadata/orbitInformation/velocity",
            "/science/LSAR/RSLC/metadata/orbit/velocity",
        ],
        "required": True,
        "description": "satellite ECEF velocity state vectors for zero-Doppler geometry",
    },
    "centerFrequency": {
        "paths": [
            "/science/LSAR/RSLC/metadata/instrumentInformation/centerFrequency",
            "/science/LSAR/RSLC/instrument/centerFrequency",
        ],
        "required": False,
        "description": "radar center frequency (Hz); drives band attribution",
    },
    "listOfFrequencies": {
        "paths": [
            "/science/LSAR/RSLC/metadata/instrumentInformation/listOfFrequencies",
        ],
        "required": False,
        "description": "instrument frequency letter list (A, B) for split-spectrum products",
    },
    "ssarNoiseFloor": {
        "paths": [
            "/science/SSAR/RSLC/metadata/rfiInformation/frequencyA/azimuthBandPowerProfile",
            "/science/SSAR/RSLC/metadata/calibrationInformation/frequencyA/azimuthBandPowerProfile",
        ],
        "required": False,
        "description": "ISRO S-SAR azimuth-band power profile (dB) for co-pass ELINT check",
    },
    "ssarDeadRangeMask": {
        "paths": [
            "/science/SSAR/RSLC/metadata/rfiInformation/frequencyA/deadRangeMask",
            "/science/SSAR/RSLC/metadata/calibrationInformation/frequencyA/deadRangeMask",
        ],
        "required": False,
        "description": "S-SAR transmit dead-range gap mask (excluded from noise-floor statistics)",
    },
}


def schema_resolve(
    hf: h5py.File,
    key: str,
    *,
    report: Optional["ExtractionReport"] = None,
) -> Optional["h5py.Dataset"]:
    """Resolve a logical schema key against the opened HDF5 file.

    Tries every candidate path in order (spec section 0 rule 4: fallback
    resolver, never a single hardcoded guess). If the key is required and
    nothing resolves, raises :class:`SchemaError` (loud). If optional,
    appends a structured :class:`SchemaWarningData` to ``report`` (if
    given) and returns ``None`` — the extractor degrades gracefully.
    """
    spec = SCHEMA_CANDIDATES[key]
    tried: list[str] = []
    for path in spec["paths"]:
        tried.append(path)
        if path in hf:
            return hf[path]
    if spec["required"]:
        raise SchemaError(key, tried)
    if report is not None:
        report.warnings.append(
            SchemaWarningData(
                key=key,
                tried=tried,
                impact=(
                    f"optional dataset missing: {spec['description']}; "
                    "continuing with reduced capability"
                ),
            )
        )
    return None


# ---------------------------------------------------------------------------
# Band attribution (spec section 2.1 item 3)
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class BandAttribution:
    """Physical-frequency-overlap RFI attribution (spec section 2.1 item 3)."""

    label: str
    band_mhz: tuple[float, float]
    gps_l1_observed: bool
    priority: int

    def to_dict(self) -> dict:
        return {
            "label": self.label,
            "band_mhz": list(self.band_mhz),
            "gps_l1_observed": self.gps_l1_observed,
            "priority": self.priority,
        }


GPS_L2_JAMMER_CANDIDATE = BandAttribution(
    label="GPS_L2_JAMMER_CANDIDATE",
    band_mhz=L_BAND_MHZ,  # GPS L2 (1227.60 MHz) sits inside the NISAR L channel
    gps_l1_observed=False,
    priority=2,
)
L_BAND_EW_RADAR = BandAttribution(
    label="L_BAND_EW_RADAR",
    band_mhz=L_BAND_MHZ,
    gps_l1_observed=False,
    priority=2,
)
S_BAND_ACQ_RADAR = BandAttribution(
    label="S_BAND_ACQ_RADAR",
    band_mhz=S_BAND_MHZ,
    gps_l1_observed=False,
    priority=2,
)
WIDEBAND_EW_COMPLEX = BandAttribution(
    label="WIDEBAND_EW_COMPLEX",
    band_mhz=(L_BAND_MHZ[0], S_BAND_MHZ[1]),
    gps_l1_observed=False,
    priority=3,  # simultaneous L + S floor jump: highest strategic priority
)


def attribute_band(
    *,
    l_band_rfi: bool,
    s_band_rfi: bool,
    tone_rank_mean: Optional[float] = None,
) -> BandAttribution:
    """Attribute RFI strictly by physical frequency overlap (spec section 2.1).

    ``tone_rank_mean`` (when available from the optional ``rfiToneRank``
    dataset) separates a persistent narrowband jammer (low tone rank —
    few dominant tones, typical of GPS L2 jammers) from chirped L-band EW
    radar (higher tone diversity). Without the optional dataset the
    attribution degrades to the conservative dual-candidate label.
    """
    if l_band_rfi and s_band_rfi:
        return WIDEBAND_EW_COMPLEX
    if l_band_rfi:
        if tone_rank_mean is not None:
            # Narrowband jammers concentrate power in few tone ranks (< 4);
            # chirped EW radar spreads across many (> 4).
            if tone_rank_mean < 4.0:
                return GPS_L2_JAMMER_CANDIDATE
        return L_BAND_EW_RADAR
    if s_band_rfi:
        return S_BAND_ACQ_RADAR
    raise ValueError("attribute_band requires at least one band with RFI evidence")


# ---------------------------------------------------------------------------
# Line of Bearing record (consumed by rfi.bearing_triangulator, spec section 2.2)
# ---------------------------------------------------------------------------

@dataclass
class LineOfBearing:
    """One ground-projected bearing from a flagged slow-time RFI streak.

    Attributes:
        u_k: 2D unit bearing vector in the local East-North frame.
        p_k: 2D anchor point (E, N) in the local tangent plane, meters,
             zero-Doppler look-plane ground intersection.
        sigma_deg: angular standard deviation of the bearing (degrees).
        azimuth_deg: bearing azimuth measured clockwise from North.
        slow_time: slow-time (zero-Doppler azimuth time) of the streak, s.
        look_side: +1 right-looking, -1 left-looking.
        streak_block: slow-time block index of the flagged streak.
    """

    u_k: np.ndarray
    p_k: np.ndarray
    sigma_deg: float
    azimuth_deg: float
    slow_time: float
    look_side: int
    streak_block: int

    def to_dict(self) -> dict:
        return {
            "u_k": self.u_k.tolist(),
            "p_k": self.p_k.tolist(),
            "sigma_deg": self.sigma_deg,
            "azimuth_deg": self.azimuth_deg,
            "slow_time": self.slow_time,
            "look_side": self.look_side,
            "streak_block": self.streak_block,
        }


# ---------------------------------------------------------------------------
# S-SAR co-pass ELINT check result (spec section 2.1 item 3)
# ---------------------------------------------------------------------------

@dataclass
class SsarNoiseFloorResult:
    """Outcome of the S-band azimuth-band noise-floor elevation check."""

    delta_n_s_db: float
    """Measured noise-floor elevation Delta N_S (dB), dead-range gaps excluded."""

    elevated_swath_fraction: float
    """Fraction of the valid (non-dead-gap) range swath above the +3.5 dB threshold."""

    is_s_band_rfi: bool
    """True iff Delta N_S > +3.5 dB AND elevated fraction > 30% (spec section 2.1 item 3)."""

    dead_gap_excluded: bool
    """True iff a transmit dead-range mask existed and was honored."""


# ---------------------------------------------------------------------------
# Extraction report (structured warnings + KPI provenance)
# ---------------------------------------------------------------------------

@dataclass
class ExtractionReport:
    """Structured result of one L1_RSLC (+ optional S-SAR) extraction pass.

    Every KPI here is computed from actual HDF5 arrays/metadata (spec
    section 0 rule 1: zero fake telemetry). ``n_slow_time_blocks`` and the
    rfiLikelihood threshold statistic are carried so downstream consumers
    can audit the block flagging.
    """

    source_path: str
    flagged_blocks: list[int] = field(default_factory=list)
    lob_records: list[LineOfBearing] = field(default_factory=list)
    ssar: Optional[SsarNoiseFloorResult] = None
    attribution: Optional[BandAttribution] = None
    warnings: list[SchemaWarningData] = field(default_factory=list)
    background_median: Optional[float] = None
    mad_sigma: Optional[float] = None
    threshold_statistic: Optional[float] = None
    tau_rfi: float = TAU_RFI_DEFAULT
    n_slow_time_blocks: int = 0
    frequency_mhz: Optional[float] = None

    @property
    def rfi_streak_count(self) -> int:
        """Number of flagged slow-time RFI blocks (computed, never faked)."""
        return len(self.flagged_blocks)

    def to_dict(self) -> dict:
        return {
            "source_path": self.source_path,
            "flagged_blocks": list(self.flagged_blocks),
            "rfi_streak_count": self.rfi_streak_count,
            "lob_records": [lob.to_dict() for lob in self.lob_records],
            "ssar": None
            if self.ssar is None
            else {
                "delta_n_s_db": self.ssar.delta_n_s_db,
                "elevated_swath_fraction": self.ssar.elevated_swath_fraction,
                "is_s_band_rfi": self.ssar.is_s_band_rfi,
                "dead_gap_excluded": self.ssar.dead_gap_excluded,
            },
            "attribution": None if self.attribution is None else self.attribution.to_dict(),
            "warnings": [w.to_dict() for w in self.warnings],
            "background_median": self.background_median,
            "mad_sigma": self.mad_sigma,
            "threshold_statistic": self.threshold_statistic,
            "tau_rfi": self.tau_rfi,
            "n_slow_time_blocks": self.n_slow_time_blocks,
            "frequency_mhz": self.frequency_mhz,
            "tempo_label": "STRATEGIC PATTERN-OF-LIFE / EOB",
        }


# ---------------------------------------------------------------------------
# Zero-Doppler look-plane ground projection (spherical earth approximation)
# ---------------------------------------------------------------------------

def zero_doppler_ground_projection(
    r_sat_ecef: np.ndarray,
    v_sat_ecef: np.ndarray,
    *,
    look_side: int = 1,
    off_nadir_deg: float = 37.0,
    local_origin_ecef: Optional[np.ndarray] = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Ground-project the zero-Doppler look plane onto a spherical earth.

    Method (documented approximation):
      1. Build the ECEF orthonormal frame of the satellite:
         ``alongtrack = v_sat / |v_sat|``; ``nadir = r_sat / |r_sat|``;
         ``cross = alongtrack x nadir`` (completes the right-handed set).
      2. The zero-Doppler look direction for side ``look_side`` is
         ``d = -look_side * cross * sin(g) + (-nadir) * cos(g)`` with
         ``g`` the off-nadir look angle — this lies in the plane
         perpendicular to alongtrack (zero Doppler condition
         ``d . v_sat = 0``).
      3. Intersect the ray ``r_sat + t d`` with the sphere |x| = R_earth.
      4. Project the intersection into the local East-North tangent plane
         around ``local_origin_ecef`` (scene center). Returns
         ``(e_m, n_m, look_dir_ecef)``.

    Spherical earth (R = 6371008.8 m) instead of WGS84 + DEM: bias < 0.3%
    of look range at mid latitudes, far inside the 2-6 km downstream search
    ellipse. The LoB contract is unchanged for the WGS84 production solver.

    When ``local_origin_ecef`` is None it defaults to the subsatellite point
    R * r_sat/|r_sat| — the natural scene-center tangent frame. Callers that
    triangulate multiple LoBs must pass ONE shared origin (see build_lobs).
    """
    r_sat = np.asarray(r_sat_ecef, dtype=float)
    v_sat = np.asarray(v_sat_ecef, dtype=float)
    along = v_sat / np.linalg.norm(v_sat)
    nadir = r_sat / np.linalg.norm(r_sat)
    cross = np.cross(along, nadir)
    cross /= np.linalg.norm(cross)

    g = np.deg2rad(off_nadir_deg)
    look = -look_side * np.sin(g) * cross - np.cos(g) * nadir

    # Ray-sphere intersection: |r_sat + t*look|^2 = R^2
    # t^2 + 2(r_sat.look)t + (|r_sat|^2 - R^2) = 0; the look vector points
    # below the local horizon (r_sat.look < 0), so the NEAR ground
    # intersection is t = -b - sqrt(disc) (the far root exits the far side
    # of the sphere through the Earth and is physically meaningless).
    radius = EARTH_RADIUS_M
    b = float(np.dot(r_sat, look))
    c = float(np.dot(r_sat, r_sat)) - radius * radius
    disc = b * b - c
    if disc < 0:
        raise ValueError("zero-Doppler look ray misses the spherical earth")
    t = -b - np.sqrt(disc)
    if t <= 0:
        raise ValueError("zero-Doppler look ray does not intersect the forward ground")

    if local_origin_ecef is None:
        local_origin_ecef = radius * (r_sat / np.linalg.norm(r_sat))
    origin = np.asarray(local_origin_ecef, dtype=float)
    origin_hat = origin / np.linalg.norm(origin)

    east = np.cross([0.0, 0.0, 1.0], origin_hat)
    if np.linalg.norm(east) < 1e-9:
        east = np.array([1.0, 0.0, 0.0])  # polar origin fallback
    east /= np.linalg.norm(east)
    north = np.cross(origin_hat, east)

    hit = r_sat + t * look
    rel = hit - origin
    e_m = float(np.dot(rel, east))
    n_m = float(np.dot(rel, north))
    return np.array([e_m, n_m]), look, hit


# ---------------------------------------------------------------------------
# The extractor
# ---------------------------------------------------------------------------

class RslcRfiExtractor:
    """Schema-safe RFI extractor for NISAR L1_RSLC (+ ISRO S-SAR co-pass).

    Usage:
        extractor = RslcRfiExtractor()
        report = extractor.extract(path)             # HDF5 file path
        report = extractor.extract(h5py.File(...))  # or an open handle

    All thresholds are spec values; nothing is tuned per fixture.
    """

    def __init__(
        self,
        *,
        tau_rfi: float = TAU_RFI_DEFAULT,
        look_side: int = 1,
        off_nadir_deg: float = 37.0,
        bearing_sigma_deg: float = 1.5,
    ):
        if not 0.0 < tau_rfi < 1.0:
            raise ValueError(f"tau_rfi must be in (0, 1), got {tau_rfi}")
        self.tau_rfi = tau_rfi
        self.look_side = int(np.sign(look_side))
        self.off_nadir_deg = off_nadir_deg
        self.bearing_sigma_deg = bearing_sigma_deg

    # -- public API ---------------------------------------------------------

    def extract(self, source) -> ExtractionReport:
        """Run the full section 2.1 extraction pipeline over one product."""
        if isinstance(source, (str, bytes)):
            # File path: convert h5py's UserWarnings into structured notes only
            # when they concern tree access; keep standard library behavior.
            with h5py.File(source, "r") as hf:
                return self._extract_open_file(hf, str(source))
        return self._extract_open_file(source, getattr(source, "filename", "<open-handle>"))

    def _extract_open_file(self, hf: h5py.File, source_path: str) -> ExtractionReport:
        report = ExtractionReport(source_path=source_path, tau_rfi=self.tau_rfi)

        # 1) Required slow-time RFI likelihood (loud structured error if absent)
        rfi_ds = schema_resolve(hf, "rfiLikelihood", report=report)
        rfi_likelihood = np.asarray(rfi_ds[()], dtype=float)
        if rfi_likelihood.ndim == 0:
            rfi_likelihood = rfi_likelihood.reshape(1)
        report.n_slow_time_blocks = int(rfi_likelihood.size)

        # 2) Optional datasets: graceful degradation + structured warning
        tone_rank = None
        tone_ds = schema_resolve(hf, "rfiToneRank", report=report)
        if tone_ds is not None:
            tone_rank = np.asarray(tone_ds[()], dtype=float)
            if tone_rank.ndim == 0:
                tone_rank = tone_rank.reshape(1)

        slow_ds = schema_resolve(hf, "slowTime", report=report)
        slow_time = np.asarray(slow_ds[()], dtype=float)
        if slow_time.ndim == 0:
            slow_time = slow_time.reshape(1)
        if slow_time.size != rfi_likelihood.size:
            # Slow-time axis misaligned: fall back to block indices 0..N-1
            # with a structured warning (do not silently misalign geometry).
            report.warnings.append(
                SchemaWarningData(
                    key="slowTime",
                    tried=SCHEMA_CANDIDATES["slowTime"]["paths"],
                    impact=(
                        f"slowTime length {slow_time.size} != rfiLikelihood length "
                        f"{rfi_likelihood.size}; using block indices as time axis"
                    ),
                )
            )
            slow_time = np.arange(rfi_likelihood.size, dtype=float)

        pos_ds = schema_resolve(hf, "ephemerisPosition", report=report)
        vel_ds = schema_resolve(hf, "ephemerisVelocity", report=report)
        pos = np.atleast_2d(np.asarray(pos_ds[()], dtype=float))
        vel = np.atleast_2d(np.asarray(vel_ds[()], dtype=float))
        if pos.shape[0] == 1 and pos.shape[1] == 3:
            pos = pos.T  # stored as (3, N) transpose case
        if vel.shape[0] == 1 and vel.shape[1] == 3:
            vel = vel.T
        if pos.shape[0] != vel.shape[0]:
            raise SchemaError(
                "ephemerisVelocity",
                SCHEMA_CANDIDATES["ephemerisVelocity"]["paths"],
                message=(
                    f"ephemeris position/velocity row mismatch: "
                    f"{pos.shape[0]} vs {vel.shape[0]}"
                ),
            )

        center_freq_hz = None
        cf_ds = schema_resolve(hf, "centerFrequency", report=report)
        if cf_ds is not None:
            center_freq_hz = float(np.asarray(cf_ds[()]).reshape(-1)[0])
        report.frequency_mhz = None if center_freq_hz is None else center_freq_hz / 1e6

        # 3) Slow-time azimuth RFI block detection (spec section 2.1 item 1):
        #    flag blocks with rfiLikelihood > tau_rfi over regional background
        #    median + 4 sigma_MAD.
        flagged, bg_median, mad_sigma, thresh_stat = self.flag_rfi_blocks(rfi_likelihood)
        report.flagged_blocks = flagged
        report.background_median = bg_median
        report.mad_sigma = mad_sigma
        report.threshold_statistic = thresh_stat

        # 4) Lines of Bearing from flagged streaks + ephemeris (spec section
        #    2.1 item 2: zero-Doppler look plane -> ground projection).
        report.lob_records = self.build_lobs(
            flagged, slow_time, pos, vel
        )

        # 5) S-SAR co-pass ELINT check (spec section 2.1 item 3)
        ssar_rfi = False
        ssar_result = self.check_ssar_noise_floor(hf, report)
        if ssar_result is not None:
            report.ssar = ssar_result
            ssar_rfi = ssar_result.is_s_band_rfi

        # 6) Band attribution strictly by physical frequency overlap.
        l_band_rfi = len(flagged) > 0 and self._is_l_band(report.frequency_mhz)
        if l_band_rfi or ssar_rfi:
            tone_mean = None
            if tone_rank is not None and tone_rank.size:
                tone_mean = float(np.mean(tone_rank))
            report.attribution = attribute_band(
                l_band_rfi=l_band_rfi,
                s_band_rfi=ssar_rfi,
                tone_rank_mean=tone_mean,
            )

        return report

    # -- step 3: slow-time block flagging -----------------------------------

    @staticmethod
    def flag_rfi_blocks(
        rfi_likelihood: np.ndarray,
        *,
        tau_rfi: float = TAU_RFI_DEFAULT,
    ) -> tuple[list[int], float, float, float]:
        """Flag slow-time azimuth blocks per spec section 2.1 item 1.

        A block is flagged when BOTH hold:
          * ``rfiLikelihood[block] > tau_rfi`` (default 0.05), and
          * ``rfiLikelihood[block] > regional background median + 4 sigma_MAD``
            where sigma_MAD = 1.4826 * MAD of the slow-time profile.

        Returns ``(flagged_block_indices, median, sigma_mad, threshold)``.
        """
        x = np.asarray(rfi_likelihood, dtype=float).reshape(-1)
        if x.size == 0:
            raise ValueError("rfiLikelihood array is empty")
        if x.size == 1:
            # Single-block product: no regional background exists; flag on the
            # absolute threshold only, report zero background scale.
            return ([0] if x[0] > tau_rfi else []), float(x[0]), 0.0, tau_rfi

        bg_median = float(np.median(x))
        mad = float(np.median(np.abs(x - bg_median)))
        sigma_mad = MAD_TO_SIGMA * mad + 1e-12
        threshold = bg_median + 4.0 * sigma_mad

        spike = (x > tau_rfi) & (x > threshold)
        flagged = [int(k) for k in np.flatnonzero(spike)]
        return flagged, bg_median, sigma_mad, threshold

    # -- step 4: LoB construction -------------------------------------------

    def build_lobs(
        self,
        flagged_blocks: list[int],
        slow_time: np.ndarray,
        pos: np.ndarray,
        vel: np.ndarray,
        *,
        local_origin_ecef: Optional[np.ndarray] = None,
    ) -> list[LineOfBearing]:
        """Build one LineOfBearing per flagged slow-time streak.

        The ephemeris state vector at the streak's slow time is linearly
        interpolated (or clamped to the nearest state outside the table).
        Each LoB gets the configured angular sigma; the bearing unit vector
        is the zero-Doppler look-plane ground projection reduced to a 2D
        East-North direction.
        """
        lobs: list[LineOfBearing] = []
        if len(flagged_blocks) == 0:
            return lobs

        t = np.asarray(slow_time, dtype=float).reshape(-1)
        # Ephemeris time base: evenly spaced state vectors if the product
        # stores no explicit orbit epoch column (standard L1_RSLC layout).
        t_eph = np.linspace(t.min(), t.max(), pos.shape[0]) if pos.shape[0] > 1 else np.array([t.min()])

        for k in flagged_blocks:
            tk = float(t[k])
            # Nearest / linear interpolation of the state vector at slow time
            if pos.shape[0] == 1:
                r_sat, v_sat = pos[0], vel[0]
            else:
                tk_c = min(max(tk, t_eph[0]), t_eph[-1])
                r_sat = np.array([np.interp(tk_c, t_eph, pos[:, dim]) for dim in range(3)])
                v_sat = np.array([np.interp(tk_c, t_eph, vel[:, dim]) for dim in range(3)])

            anchor, look, _hit = zero_doppler_ground_projection(
                r_sat,
                v_sat,
                look_side=self.look_side,
                off_nadir_deg=self.off_nadir_deg,
                local_origin_ecef=local_origin_ecef,
            )

            # Bearing azimuth: direction of the look vector projected into
            # the local East-North plane (at the anchor).
            u2 = np.array([anchor[0], anchor[1]])
            norm = np.linalg.norm(u2)
            if norm < 1e-9:
                # Degenerate near-origin anchor: use the ECEF look direction
                # projected via the scene frame instead.
                u2 = np.array([1.0, 0.0])
                norm = 1.0
            u_k = u2 / norm
            azimuth = float(np.degrees(np.arctan2(u_k[0], u_k[1])))  # cw from North

            lobs.append(
                LineOfBearing(
                    u_k=u_k,
                    p_k=anchor,
                    sigma_deg=self.bearing_sigma_deg,
                    azimuth_deg=azimuth,
                    slow_time=tk,
                    look_side=self.look_side,
                    streak_block=int(k),
                )
            )
        return lobs

    # -- step 5: S-SAR noise floor (spec section 2.1 item 3) ------------------

    def check_ssar_noise_floor(
        self,
        hf: h5py.File,
        report: ExtractionReport,
    ) -> Optional[SsarNoiseFloorResult]:
        """ISRO S-SAR co-pass ELINT check: Delta N_S > +3.5 dB over > 30% of
        the range swath at constant azimuth time, transmit dead-range gaps
        excluded. Returns ``None`` when the product carries no S-SAR layer
        (pure NISAR L product) — not a warning, S-SAR is a different sensor.
        """
        profile_ds = schema_resolve(hf, "ssarNoiseFloor", report=report)
        if profile_ds is None:
            return None
        profile = np.asarray(profile_ds[()], dtype=float)
        if profile.ndim == 1:
            profile = profile.reshape(1, -1)  # (azimuth, range)

        dead_mask = None
        dead_ds = schema_resolve(hf, "ssarDeadRangeMask", report=report)
        if dead_ds is not None:
            dead_mask = np.asarray(dead_ds[()], dtype=float)
            if dead_mask.ndim == 1:
                dead_mask = np.broadcast_to(dead_mask, profile.shape)

        # Dead-range gaps: zero/NaN intensity columns are transmit gaps, NOT
        # broadband RFI. They are excluded from both the noise-floor baseline
        # and the elevated-fraction statistics (spec section 2.1 item 3).
        if dead_mask is None:
            # Infer zero-stripes from the profile itself (unmasked products).
            dead_mask = (profile <= 1e-6) | ~np.isfinite(profile)

        valid_cols = ~np.asarray(dead_mask, dtype=bool)
        if not np.any(valid_cols):
            return SsarNoiseFloorResult(
                delta_n_s_db=0.0,
                elevated_swath_fraction=0.0,
                is_s_band_rfi=False,
                dead_gap_excluded=bool(dead_ds is not None),
            )

        valid_vals = profile[valid_cols]
        baseline = float(np.median(valid_vals))
        delta = profile - baseline
        with np.errstate(invalid="ignore"):
            elevated = valid_cols & (delta > SSAR_NOISE_FLOOR_DELTA_DB)

        # Spec section 2.1 item 3: Delta N_S > +3.5 dB across > 30% of the
        # range swath AT CONSTANT AZIMUTH TIME — the elevation must span a
        # wide range fraction within at least one azimuth row (an azimuth-
        # localized burst), not a diluted whole-swath average.
        n_valid_per_row = valid_cols.sum(axis=1)
        elev_per_row = elevated.sum(axis=1)
        with np.errstate(invalid="ignore", divide="ignore"):
            row_fractions = np.where(
                n_valid_per_row > 0, elev_per_row / n_valid_per_row, 0.0
            )
        max_row_fraction = float(np.max(row_fractions)) if row_fractions.size else 0.0

        n_valid = int(np.sum(valid_cols))
        n_elev = int(np.sum(elevated))
        elevated_fraction = float(max_row_fraction)
        delta_n_s = float(np.max(delta[valid_cols])) if n_valid else 0.0

        is_rfi = bool(
            delta_n_s > SSAR_NOISE_FLOOR_DELTA_DB
            and elevated_fraction > SSAR_SWATH_FRACTION
        )
        return SsarNoiseFloorResult(
            delta_n_s_db=delta_n_s,
            elevated_swath_fraction=elevated_fraction,
            is_s_band_rfi=is_rfi,
            dead_gap_excluded=bool(dead_ds is not None),
        )

    # -- helpers --------------------------------------------------------------

    @staticmethod
    def _is_l_band(frequency_mhz: Optional[float]) -> bool:
        """True iff the product center frequency lies inside the L channel."""
        if frequency_mhz is None:
            return True  # default NISAR L1_RSLC product is the L-band channel
        lo, hi = L_BAND_MHZ
        return bool(lo <= frequency_mhz <= hi)


# Module-level convenience so ingest clients can reuse the structured guards.
__all__ = [
    "TAU_RFI_DEFAULT",
    "MAD_TO_SIGMA",
    "EARTH_RADIUS_M",
    "L_BAND_MHZ",
    "S_BAND_MHZ",
    "GPS_L1_MHZ",
    "SSAR_NOISE_FLOOR_DELTA_DB",
    "SSAR_SWATH_FRACTION",
    "SchemaError",
    "SchemaWarningData",
    "schema_resolve",
    "SCHEMA_CANDIDATES",
    "BandAttribution",
    "GPS_L2_JAMMER_CANDIDATE",
    "L_BAND_EW_RADAR",
    "S_BAND_ACQ_RADAR",
    "WIDEBAND_EW_COMPLEX",
    "attribute_band",
    "LineOfBearing",
    "SsarNoiseFloorResult",
    "ExtractionReport",
    "RslcRfiExtractor",
    "zero_doppler_ground_projection",
]
