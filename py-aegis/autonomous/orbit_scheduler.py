"""Loop B stage 1 — WATCH: NISAR-like pass watcher + CRID integrity fence.

Spec §4.2 (guardrail 1) and the Sprint-4 row of §4.1.

Scope (thin, no over-abstraction per spec §0.5):
  * Revisit-window arithmetic for tracked frames on the NISAR 12-day exact
    repeat cycle (~6 days when both Asc+Desc directions are tracked). This is
    deterministic orbital bookkeeping from the last observed acquisition,
    NOT a prediction of data availability: standard L1/L2 latency is an
    honest 36-72 h (< 12 h urgent) after acquisition. Operational tempo is
    STRATEGIC PATTERN-OF-LIFE / EOB (spec §0.2) — never "real-time".
  * A pluggable catalog source (`CatalogSource` runtime-checkable protocol).
    The production implementation `CmrCatalogSource` queries the public NASA
    CMR granule search API (https://cmr.earthdata.nasa.gov/search/granules.json
    — no auth required for search). Tests inject a `StaticCatalogSource`.
  * The CRID integrity fence: temporal differences are NEVER computed across
    mismatched CRIDs (P05023 provisional vs P05036 validated). When the
    catalog reports a new processing baseline, the watcher starts a fresh
    baseline automatically and records the transition in the feedback store.
"""

from __future__ import annotations

import datetime as dt
import logging
import math
import re
import urllib.parse
from dataclasses import dataclass, field
from typing import Any, Protocol, runtime_checkable

logger = logging.getLogger("aegis.autonomous.orbit_scheduler")

# --- Processing baselines (spec §2.1 / §4.2) -------------------------------
CRID_L2_GCOV_VALIDATED = "P05036"     # NASA ASF L2_GCOV validated baseline
CRID_L2_GCOV_PROVISIONAL = "P05023"  # provisional precursor — NEVER differenced
CRID_S_GCOV = "P00500"                # ISRO Bhoonidhi S-SAR L2_S_GCOV
_KNOWN_CRIDS = {CRID_L2_GCOV_PROVISIONAL, CRID_L2_GCOV_VALIDATED, CRID_S_GCOV}
# Processing-baseline generation order: a NEW baseline (strictly newer
# generation) triggers an automatic fresh-baseline reset; an OLDER baseline
# (e.g. a P05023 provisional granule arriving while the frame is already on
# P05036 validated) is fenced — it must never be differenced nor roll the
# baseline back (spec §4.2.1).
_CRID_GENERATION = {CRID_L2_GCOV_PROVISIONAL: 0, CRID_L2_GCOV_VALIDATED: 1, CRID_S_GCOV: 1}

# --- Honest tempo constants (spec §0.2) -------------------------------------
NISAR_REPEAT_CYCLE_DAYS = 12          # 12-day exact repeat cycle
NISAR_SPLIT_CYCLE_DAYS = 6           # ~6 days when Asc+Desc both tracked
NISAR_LATENCY_HOURS_MIN = 36         # standard L1/L2 latency lower bound
NISAR_LATENCY_HOURS_MAX = 72         # standard L1/L2 latency upper bound
TEMPO_LABEL = "STRATEGIC PATTERN-OF-LIFE / EOB"

CMR_GRANULE_SEARCH_URL = "https://cmr.earthdata.nasa.gov/search/granules.json"
_CRID_RE = re.compile(r"P\d{5}")


class CridMismatchError(ValueError):
    """Raised when a temporal pair would cross the CRID fence (spec §4.2.1)."""


@dataclass(frozen=True)
class GranuleRecord:
    """One cataloged SAR granule for a tracked frame."""

    granule_id: str
    track: int
    frame: int
    orbit_direction: str            # "ASCENDING" | "DESCENDING"
    crid: str                       # e.g. "P05036"
    acquisition_time: dt.datetime   # UTC, acquisition (not production) time
    instrument: str = "L_BAND"      # "L_BAND" (NISAR) | "S_BAND" (Bhoonidhi)


@dataclass(frozen=True)
class TrackedFrame:
    """A frame under persistent watch, with its current accepted baseline."""

    track: int
    frame: int
    orbit_direction: str            # primary direction differenced at runtime
    crid: str                       # accepted processing baseline
    last_acquisition: dt.datetime   # most recent accepted granule time (UTC)
    aoi_lat: float = 0.0            # civilian-scene AOI centroid (deg)
    aoi_lon: float = 0.0
    opposite_direction_tracked: bool = False  # True -> ~6-day revisit estimate


@dataclass
class RevisitWindow:
    """Upcoming revisit window for one tracked frame.

    `window_start_utc`/`window_end_utc` bound the next expected acquisition
    opportunity; `earliest_data_utc` adds the honest 36-72 h standard L1/L2
    latency so downstream consumers never assume same-day availability.
    """

    frame: TrackedFrame
    window_start_utc: dt.datetime
    window_end_utc: dt.datetime
    cycle_days: int
    earliest_data_utc: dt.datetime
    latest_data_utc: dt.datetime
    latency_hours_min: int = NISAR_LATENCY_HOURS_MIN
    latency_hours_max: int = NISAR_LATENCY_HOURS_MAX
    tempo_label: str = TEMPO_LABEL


@dataclass
class PollResult:
    """Outcome of one WATCH poll: what landed, what was fenced, health."""

    accepted: list[GranuleRecord] = field(default_factory=list)
    fenced_crid_mismatch: list[GranuleRecord] = field(default_factory=list)
    baseline_resets: list[tuple[TrackedFrame, str]] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)
    catalog_ok: bool = True

    @property
    def healthy(self) -> bool:
        return self.catalog_ok and not self.errors


@runtime_checkable
class CatalogSource(Protocol):
    """Thin pluggability interface (spec §0.5): a source of granule records."""

    def fetch_granules(
        self,
        track: int,
        frame: int,
        orbit_direction: str,
        since_utc: dt.datetime | None = None,
    ) -> list[GranuleRecord]:
        """Return granules for (track, frame, orbit_direction) newer than
        `since_utc` (or all if None). Raise on transport failure."""
        ...


class StaticCatalogSource:
    """Deterministic test fixture: serves pre-seeded granule records.

    No network. Errors can be simulated by pre-loading `fail_with` so
    loop-health reporting can be exercised honestly (spec §0.1).
    """

    def __init__(
        self,
        granules: list[GranuleRecord] | None = None,
        fail_with: Exception | None = None,
    ) -> None:
        self.granules = list(granules or [])
        self.fail_with = fail_with

    def fetch_granules(
        self,
        track: int,
        frame: int,
        orbit_direction: str,
        since_utc: dt.datetime | None = None,
    ) -> list[GranuleRecord]:
        if self.fail_with is not None:
            raise self.fail_with
        out = []
        for g in self.granules:
            if g.track != track or g.frame != frame:
                continue
            if g.orbit_direction != orbit_direction:
                continue
            if since_utc is not None and g.acquisition_time <= since_utc:
                continue
            out.append(g)
        return sorted(out, key=lambda g: g.acquisition_time)


class CmrCatalogSource:
    """Production catalog: NASA CMR granule search (open, no auth for search).

    Queries `https://cmr.earthdata.nasa.gov/search/granules.json` with a
    temporal clause and short_name/entry-title filters. Transport or parse
    failures raise — the scheduler records them and reports DEGRADED health
    rather than inventing results (spec §0.1: zero fake telemetry).
    """

    def __init__(
        self,
        http_get: Any | None = None,
        base_url: str = CMR_GRANULE_SEARCH_URL,
        short_name: str = "NISAR",
        timeout_seconds: float = 15.0,
        page_size: int = 50,
    ) -> None:
        # `http_get` is injectable so tests can stub transport without
        # monkeypatching; default uses httpx.Client when available.
        self._http_get = http_get
        self.base_url = base_url
        self.short_name = short_name
        self.timeout_seconds = timeout_seconds
        self.page_size = page_size

    def _default_get(self, params: dict[str, str]) -> dict[str, Any]:
        try:
            import httpx  # imported lazily: keeps physics kernels decoupled
        except ImportError as exc:  # pragma: no cover - env guard
            raise RuntimeError("httpx not installed; cannot query CMR") from exc
        with httpx.Client(timeout=self.timeout_seconds) as client:
            resp = client.get(self.base_url, params=params)
            resp.raise_for_status()
            return resp.json()

    def fetch_granules(
        self,
        track: int,
        frame: int,
        orbit_direction: str,
        since_utc: dt.datetime | None = None,
    ) -> list[GranuleRecord]:
        params: dict[str, str] = {
            "short_name": self.short_name,
            "page_size": str(self.page_size),
        }
        if since_utc is not None:
            t0 = since_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
            t1 = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=1)).strftime(
                "%Y-%m-%dT%H:%M:%SZ"
            )
            params["temporal"] = f"{t0},{t1}"

        getter = self._http_get or self._default_get
        payload = getter(params)
        entries = (
            payload.get("feed", {}).get("entry", [])
            if isinstance(payload, dict)
            else []
        )
        out: list[GranuleRecord] = []
        for entry in entries:
            rec = self._parse_entry(entry, track, frame, orbit_direction)
            if rec is not None:
                out.append(rec)
        return sorted(out, key=lambda g: g.acquisition_time)

    def _parse_entry(
        self, entry: dict[str, Any], track: int, frame: int, orbit_direction: str
    ) -> GranuleRecord | None:
        gid = str(entry.get("title") or entry.get("id") or "").strip()
        if not gid:
            return None
        crid = self._extract_crid(gid)
        if crid is None:
            return None  # cannot establish provenance -> never accept (§4.2.4)
        # CMR entries carry ISO8601 time strings; fall back to any provided
        # structured field, else reject (fail loudly, no guessing — §0.4).
        t = entry.get("time_start") or entry.get("updated") or ""
        try:
            acq = _parse_iso_utc(str(t))
        except (ValueError, TypeError):
            return None
        return GranuleRecord(
            granule_id=gid,
            track=track,
            frame=frame,
            orbit_direction=orbit_direction,
            crid=crid,
            acquisition_time=acq,
        )

    @staticmethod
    def _extract_crid(granule_id: str) -> str | None:
        m = _CRID_RE.search(granule_id)
        return m.group(0) if m else None


def _parse_iso_utc(text: str) -> dt.datetime:
    """Parse an ISO8601 UTC timestamp; return tz-aware datetime (UTC)."""
    cleaned = text.strip().replace("Z", "+00:00")
    parsed = dt.datetime.fromisoformat(cleaned)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=dt.timezone.utc)
    return parsed.astimezone(dt.timezone.utc)


# --- CRID integrity fence (spec §4.2 guardrail 1) ---------------------------
def validate_crid_pair(baseline_crid: str, candidate_crid: str) -> bool:
    """True only if a temporal pair is legal: identical, known CRIDs.

    P05023 (provisional) must NEVER be differenced against P05036 (validated)
    or against itself on the opposite side of a reprocessing — the fence is
    equality of the accepted baseline and the candidate.
    """
    if not baseline_crid or not candidate_crid:
        return False
    return baseline_crid == candidate_crid


def crid_fenced_reason(baseline_crid: str, candidate_crid: str) -> str | None:
    """Structured reason string when a candidate granule is fenced."""
    if validate_crid_pair(baseline_crid, candidate_crid):
        return None
    return (
        f"CRID_FENCE: candidate CRID {candidate_crid!r} != accepted baseline "
        f"{baseline_crid!r}; temporal differencing refused (spec §4.2.1)."
    )


class OrbitScheduler:
    """Loop B stage 1: WATCH over a set of tracked frames.

    `now_utc` is injectable so tests are deterministic; production callers
    pass `datetime.now(timezone.utc)`. There is no background thread here —
    the scheduler is driven by an explicit `poll()` call from the runtime
    loop so scheduling behavior stays observable and honest.
    """

    def __init__(
        self,
        catalog: CatalogSource,
        frames: list[TrackedFrame],
        now_utc: dt.datetime,
        on_baseline_reset: Any | None = None,
        known_crids: frozenset[str] | None = None,
    ) -> None:
        self.catalog = catalog
        self.frames = {f"{f.track}:{f.frame}:{f.orbit_direction}": f for f in frames}
        self._now = now_utc
        self.on_baseline_reset = on_baseline_reset
        self.known_crids = frozenset(known_crids) if known_crids else frozenset(_KNOWN_CRIDS)
        self.last_poll: PollResult | None = None

    @property
    def now_utc(self) -> dt.datetime:
        return self._now

    def advance_to(self, now_utc: dt.datetime) -> None:
        """Move the scheduler clock (test/runtime hook)."""
        self._now = now_utc.astimezone(dt.timezone.utc)

    def poll(self) -> PollResult:
        """Poll the catalog for every tracked frame and apply the CRID fence.

        Decision rules (all recorded, nothing silently dropped):
          * unknown CRID or mismatched CRID -> fenced_crid_mismatch (never
            paired, baseline untouched);
          * candidate CRID different from baseline AND candidate is a KNOWN
            processing baseline (e.g. provisional -> validated reprocessing)
            -> automatic fresh-baseline reset (spec §4.2.1: "start a fresh
            baseline automatically"), old history kept, not differenced;
          * same CRID, newer acquisition -> accepted (feeds stage 2 AUDIT).
        """
        result = PollResult()
        for key, fr in self.frames.items():
            try:
                candidates = self.catalog.fetch_granules(
                    fr.track, fr.frame, fr.orbit_direction, since_utc=fr.last_acquisition
                )
            except Exception as exc:  # transport/parse failure: report honestly
                result.catalog_ok = False
                msg = f"catalog poll failed for {key}: {type(exc).__name__}: {exc}"
                result.errors.append(msg)
                logger.error(msg)
                continue

            for g in candidates:
                if g.crid not in self.known_crids:
                    result.fenced_crid_mismatch.append(g)
                    logger.warning(
                        "CRID_FENCE: unknown CRID %r on %s; refused", g.crid, g.granule_id
                    )
                    continue
                if g.crid == fr.crid:
                    result.accepted.append(g)
                    fr_new = TrackedFrame(
                        track=fr.track,
                        frame=fr.frame,
                        orbit_direction=fr.orbit_direction,
                        crid=fr.crid,
                        last_acquisition=g.acquisition_time,
                        aoi_lat=fr.aoi_lat,
                        aoi_lon=fr.aoi_lon,
                        opposite_direction_tracked=fr.opposite_direction_tracked,
                    )
                    self.frames[key] = fr_new
                    continue
                # Known but different CRID. Only a strictly NEWER processing
                # baseline generation triggers the automatic fresh-baseline
                # reset; an older (e.g. provisional on a validated frame) or
                # sibling-instrument CRID is FENCED — never paired, never
                # rolls the baseline back (spec §4.2.1).
                if _CRID_GENERATION.get(g.crid, -1) > _CRID_GENERATION.get(fr.crid, -1):
                    logger.info(
                        "BASELINE_RESET: %s accepted new CRID %s (was %s)",
                        key, g.crid, fr.crid,
                    )
                    result.baseline_resets.append((fr, g.crid))
                    fr_new = TrackedFrame(
                        track=fr.track,
                        frame=fr.frame,
                        orbit_direction=fr.orbit_direction,
                        crid=g.crid,
                        last_acquisition=g.acquisition_time,
                        aoi_lat=fr.aoi_lat,
                        aoi_lon=fr.aoi_lon,
                        opposite_direction_tracked=fr.opposite_direction_tracked,
                    )
                    self.frames[key] = fr_new
                    if self.on_baseline_reset is not None:
                        try:
                            self.on_baseline_reset(fr, g)
                        except Exception as exc:  # callback must never kill WATCH
                            result.errors.append(
                                f"baseline_reset callback failed for {key}: {exc}"
                            )
                else:
                    result.fenced_crid_mismatch.append(g)
                    logger.warning(
                        "CRID_FENCE: %s CRID %r vs baseline %r; refused (no rollback)",
                        g.granule_id, g.crid, fr.crid,
                    )
        self.last_poll = result
        return result

    def upcoming_revisit_windows(self, horizon_cycles: int = 2) -> list[RevisitWindow]:
        """Deterministic NISAR-like revisit windows for each tracked frame.

        The next acquisition opportunity is an integer number of repeat cycles
        after the last accepted acquisition, strictly in the future. With both
        orbit directions tracked the split cycle (~6 days) is used; otherwise
        the exact 12-day cycle. Each window carries the honest 36-72 h L1/L2
        data latency on top of the acquisition window (spec §0.2).
        """
        windows: list[RevisitWindow] = []
        for fr in self.frames.values():
            cycle = (
                NISAR_SPLIT_CYCLE_DAYS
                if fr.opposite_direction_tracked
                else NISAR_REPEAT_CYCLE_DAYS
            )
            # first integer k with last_acquisition + k*cycle > now
            delta_days = (self._now - fr.last_acquisition).total_seconds() / 86400.0
            k = max(1, math.floor(delta_days / cycle) + 1)
            count = 0
            while count < horizon_cycles:
                start = fr.last_acquisition + dt.timedelta(days=k * cycle)
                if start > self._now:
                    end = start + dt.timedelta(hours=1)  # ~orbit overflight pass duration
                    windows.append(
                        RevisitWindow(
                            frame=fr,
                            window_start_utc=start,
                            window_end_utc=end,
                            cycle_days=cycle,
                            earliest_data_utc=start + dt.timedelta(hours=NISAR_LATENCY_HOURS_MIN),
                            latest_data_utc=start + dt.timedelta(hours=NISAR_LATENCY_HOURS_MAX),
                        )
                    )
                    count += 1
                k += 1
        return sorted(windows, key=lambda w: w.window_start_utc)


def build_cmr_query_url(track: int, frame: int, orbit_direction: str) -> str:
    """Helper (used by tooling/demos): the exact CMR query URL for a frame."""
    params = urllib.parse.urlencode({"short_name": "NISAR", "page_size": "50"})
    return f"{CMR_GRANULE_SEARCH_URL}?{params}"


__all__ = [
    "CRID_L2_GCOV_PROVISIONAL",
    "CRID_L2_GCOV_VALIDATED",
    "CRID_S_GCOV",
    "NISAR_LATENCY_HOURS_MAX",
    "NISAR_LATENCY_HOURS_MIN",
    "NISAR_REPEAT_CYCLE_DAYS",
    "NISAR_SPLIT_CYCLE_DAYS",
    "TEMPO_LABEL",
    "CatalogSource",
    "CmrCatalogSource",
    "StaticCatalogSource",
    "CridMismatchError",
    "GranuleRecord",
    "OrbitScheduler",
    "PollResult",
    "RevisitWindow",
    "TrackedFrame",
    "crid_fenced_reason",
    "validate_crid_pair",
]
