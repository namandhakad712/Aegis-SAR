"""Loop B stage 2 — AUDIT: frame integrity watchdog before fusion.

Spec §4.2 stage 2 and guardrails 1-2; Sprint-4 row of §4.1.

A frame candidate is audited on four gates before it is allowed to touch the
rolling baseline:

  1. CRID consistency     — pairing across mismatched CRIDs (P05023 vs
     P05036) is impossible; the fence lives in orbit_scheduler and is
     re-asserted here so AUDIT cannot be bypassed (spec §4.2.1).
  2. Instrument-gap dates — a candidate whose acquisition date falls inside
     a declared instrument gap / calibration outage is rejected.
  3. Coregistration RMS    — candidate-to-baseline coregistration quality
     must be < 0.5 px; a higher RMS means the pair is unusable for temporal
     differencing.
  4. Frame-wide storm anomaly — fewer than 25% of frame pixels may exceed
     2.5 sigma of the frame's background; a frame-wide weather/ISM burst
     fails the audit (spec §0: storm confounder must not fake an earthwork).

On ANY failure the watchdog:
  * marks the frame QUARANTINE_FRAME,
  * writes a structured alert log entry (JSON record via the `aegis.audit`
     logger and to the feedback store when one is attached),
  * and NEVER mutates the rolling baseline — the quarantined candidate is
     discarded so the baseline stays byte-identical (spec §4.2: "never
     corrupt baseline"). On subsequent passes the frame is re-audited from
     the same untouched baseline.

Everything is deterministic: the anomaly fraction is computed from real
array statistics (median + MAD sigma), never estimated or randomized.
"""

from __future__ import annotations

import datetime as dt
import json
import logging
import math
from dataclasses import dataclass, field
from typing import Any, Iterable

logger = logging.getLogger("aegis.audit")

# --- Audit thresholds (spec §4.2 stage 2; do not weaken) ----------------------
MAX_COREG_RMS_PX = 0.5            # coregistration RMS must be < 0.5 px
MAX_STORM_PIXEL_FRACTION = 0.25   # < 25% of pixels may exceed 2.5 sigma
STORM_SIGMA_THRESHOLD = 2.5      # sigma multiplier for the storm gate

QUARANTINE_FRAME = "QUARANTINE_FRAME"
AUDIT_PASS = "AUDIT_PASS"

# Gaussian consistency constant for estimator 2 in storm_stats: the MAD of
# the below-median half of a unit Gaussian is ~0.3993 sigma, so scaling a
# half-conditional MAD by 1/0.3993 yields a sigma-consistent background
# scale (analogous to the 1.4826 constant for full-field MAD).
HALF_BACKGROUND_MAD_CONSISTENCY = 2.5044


@dataclass(frozen=True)
class InstrumentGap:
    """A declared instrument/calibration outage window (UTC)."""

    instrument: str          # "L_BAND" | "S_BAND" | "BOTH"
    start_utc: dt.datetime
    end_utc: dt.datetime
    reason: str = "declared instrument gap"


@dataclass(frozen=True)
class FrameCandidate:
    """A frame image pair offered to fusion, plus its quality metrics.

    Metrics arrive from upstream processing (they are measured, not invented):
      * `coreg_rms_px` — coregistration RMS in pixels for the
        candidate-to-baseline registration;
      * `residual_field` — the temporal-residual pixel array the storm gate
        evaluates (must be a real measured field, zero work when absent).
    """

    granule_id: str
    track: int
    frame: int
    orbit_direction: str
    crid: str
    acquisition_time: dt.datetime
    coreg_rms_px: float
    residual_field: Any | None = None   # 2-D array-like of residuals
    instrument: str = "L_BAND"


@dataclass
class AuditFinding:
    """One structured audit outcome for one candidate."""

    check: str
    passed: bool
    detail: str
    measured: dict[str, float] = field(default_factory=dict)


@dataclass
class AuditReport:
    """Full audit result for one frame candidate."""

    candidate: FrameCandidate
    status: str                      # AUDIT_PASS | QUARANTINE_FRAME
    findings: list[AuditFinding] = field(default_factory=list)
    quarantined_at: dt.datetime | None = None
    baseline_snapshot: dict[str, Any] = field(default_factory=dict)

    @property
    def passed(self) -> bool:
        return self.status == AUDIT_PASS

    def to_alert_record(self) -> dict[str, Any]:
        """Structured alert log entry (machine-readable, court-grade)."""
        return {
            "alert_type": self.status,
            "granule_id": self.candidate.granule_id,
            "track": self.candidate.track,
            "frame": self.candidate.frame,
            "orbit_direction": self.candidate.orbit_direction,
            "crid": self.candidate.crid,
            "acquisition_time": (
                self.candidate.acquisition_time.isoformat()
                if self.candidate.acquisition_time else None
            ),
            "quarantined_at": (
                self.quarantined_at.isoformat() if self.quarantined_at else None
            ),
            "findings": [
                {"check": f.check, "passed": f.passed, "detail": f.detail,
                 "measured": f.measured}
                for f in self.findings
            ],
            "baseline_untouched": True,
        }


class DriftWatchdog:
    """Audits frame candidates before fusion (Loop B stage 2).

    Holds an in-memory rolling baseline per (track, frame, orbit_direction).
    `attach_store` wires the audit trail into the SQLite feedback store;
    `instrument_gaps` rejects candidates acquired inside declared outages.

    The baseline is append-only through `commit()`, and `commit()` REFUSES
    any candidate whose audit report is not AUDIT_PASS — which is the
    mechanism that makes baseline corruption structurally impossible.
    """

    def __init__(
        self,
        now_utc: dt.datetime,
        instrument_gaps: Iterable[InstrumentGap] = (),
        store: Any | None = None,
    ) -> None:
        self._now = now_utc
        self.instrument_gaps = list(instrument_gaps)
        self._store = None
        self._baselines: dict[str, dict[str, Any]] = {}
        self._quarantine: dict[str, list[dict[str, Any]]] = {}
        if store is not None:
            self.attach_store(store)

    @property
    def now_utc(self) -> dt.datetime:
        return self._now

    def attach_store(self, store: Any) -> None:
        """Attach a feedback store (duck-typed: needs record_alert)."""
        self._store = store

    # -- baseline management -------------------------------------------------
    def seed_baseline(
        self,
        track: int,
        frame: int,
        orbit_direction: str,
        crid: str,
        granule_ids: list[str],
        acquisition_time: dt.datetime,
    ) -> None:
        """Register the accepted starting baseline for a frame key."""
        key = f"{track}:{frame}:{orbit_direction}"
        self._baselines[key] = {
            "track": track,
            "frame": frame,
            "orbit_direction": orbit_direction,
            "crid": crid,
            "granule_ids": list(granule_ids),
            "last_acquisition": acquisition_time,
        }

    def baseline(self, track: int, frame: int, orbit_direction: str) -> dict[str, Any] | None:
        """Deep copy of the current baseline record (None if absent)."""
        key = f"{track}:{frame}:{orbit_direction}"
        base = self._baselines.get(key)
        if base is None:
            return None
        return {
            "track": base["track"],
            "frame": base["frame"],
            "orbit_direction": base["orbit_direction"],
            "crid": base["crid"],
            "granule_ids": list(base["granule_ids"]),
            "last_acquisition": base["last_acquisition"],
        }

    def quarantine_log(self, track: int, frame: int, orbit_direction: str) -> list[dict[str, Any]]:
        key = f"{track}:{frame}:{orbit_direction}"
        return [dict(r) for r in self._quarantine.get(key, [])]

    def quarantine_log_all(self) -> dict[str, list[dict[str, Any]]]:
        """All quarantine records, keyed by 'track:frame:orbit_direction'."""
        return {k: [dict(r) for r in v] for k, v in self._quarantine.items()}

    # -- gate implementations ------------------------------------------------
    def _check_crid(self, cand: FrameCandidate, baseline: dict[str, Any] | None) -> AuditFinding:
        if baseline is None:
            return AuditFinding(
                check="CRID_CONSISTENCY",
                passed=True,
                detail="no prior baseline: candidate becomes fresh baseline",
            )
        if baseline["crid"] == cand.crid:
            return AuditFinding(
                check="CRID_CONSISTENCY",
                passed=True,
                detail=f"candidate CRID {cand.crid} matches baseline",
            )
        return AuditFinding(
            check="CRID_CONSISTENCY",
            passed=False,
            detail=(
                f"CRID fence violation: candidate {cand.crid} vs baseline "
                f"{baseline['crid']} — temporal differencing across mismatched "
                "CRIDs refused (spec §4.2.1)"
            ),
            measured={"crid_mismatch": 1.0},
        )

    def _check_instrument_gap(self, cand: FrameCandidate) -> AuditFinding:
        for gap in self.instrument_gaps:
            applies = gap.instrument in (cand.instrument, "BOTH")
            if applies and gap.start_utc <= cand.acquisition_time <= gap.end_utc:
                return AuditFinding(
                    check="INSTRUMENT_GAP_DATE",
                    passed=False,
                    detail=(
                        f"acquisition {cand.acquisition_time.isoformat()} falls "
                        f"inside declared {gap.instrument} instrument gap "
                        f"[{gap.start_utc.isoformat()} .. {gap.end_utc.isoformat()}]: {gap.reason}"
                    ),
                )
        return AuditFinding(
            check="INSTRUMENT_GAP_DATE",
            passed=True,
            detail="acquisition date outside all declared instrument gaps",
        )

    def _check_coreg(self, cand: FrameCandidate) -> AuditFinding:
        rms = float(cand.coreg_rms_px)
        finite = math.isfinite(rms)
        passed = finite and rms < MAX_COREG_RMS_PX
        detail = (
            f"coregistration RMS {rms:.4f} px < {MAX_COREG_RMS_PX} px threshold"
            if passed
            else f"coregistration RMS {rms:.4f} px fails < {MAX_COREG_RMS_PX} px threshold"
        )
        if not finite:
            detail = f"coregistration RMS {rms!r} is non-finite; frame unusable"
        return AuditFinding(
            check="COREG_RMS",
            passed=passed,
            detail=detail,
            measured={"coreg_rms_px": rms},
        )

    def _check_storm(self, cand: FrameCandidate) -> AuditFinding:
        arr = cand.residual_field
        if arr is None:
            return AuditFinding(
                check="FRAME_STORM_ANOMALY",
                passed=True,
                detail="no residual field supplied; storm gate not triggered",
            )
        stats = storm_stats(arr)
        fraction = stats["storm_fraction"]
        passed = stats["n_pixels"] > 0 and fraction < MAX_STORM_PIXEL_FRACTION
        detail = (
            f"{stats['n_exceed']}/{stats['n_pixels']} pixels "
            f"({fraction * 100:.2f}%) exceed {STORM_SIGMA_THRESHOLD} sigma of the "
            f"frame background (limit {MAX_STORM_PIXEL_FRACTION * 100:.0f}%)"
        )
        return AuditFinding(
            check="FRAME_STORM_ANOMALY",
            passed=passed,
            detail=detail,
            measured={
                "storm_fraction": fraction,
                "sigma_threshold": STORM_SIGMA_THRESHOLD,
                "n_exceed": float(stats["n_exceed"]),
                "n_pixels": float(stats["n_pixels"]),
            },
        )

    # -- audit entry point ---------------------------------------------------
    def audit(self, cand: FrameCandidate) -> AuditReport:
        """Run all four gates; return the report WITHOUT touching baseline."""
        key = f"{cand.track}:{cand.frame}:{cand.orbit_direction}"
        baseline = self.baseline(cand.track, cand.frame, cand.orbit_direction)
        findings = [
            self._check_crid(cand, baseline),
            self._check_instrument_gap(cand),
            self._check_coreg(cand),
            self._check_storm(cand),
        ]
        passed = all(f.passed for f in findings)
        report = AuditReport(
            candidate=cand,
            status=AUDIT_PASS if passed else QUARANTINE_FRAME,
            findings=findings,
            quarantined_at=None if passed else self._now,
            baseline_snapshot=baseline or {},
        )
        if passed:
            return report

        # QUARANTINE: structured alert + record; baseline untouched.
        record = report.to_alert_record()
        log_line = json.dumps(record, sort_keys=True, default=str)
        logger.error("QUARANTINE_FRAME %s", log_line)
        self._quarantine.setdefault(key, []).append(record)
        if self._store is not None:
            try:
                self._store.record_alert(record)
            except Exception as exc:  # store outage must not hide the audit
                logger.error("alert store write failed: %s", exc)
        return report

    def commit(self, report: AuditReport) -> dict[str, Any]:
        """Commit an AUDIT_PASS report to the rolling baseline.

        Raises PermissionError on any quarantine finding — the ONLY write
        path into the baseline refuses failed audits by construction, so a
        corrupted frame can never displace the accepted baseline (spec §4.2).
        """
        if not report.passed:
            raise PermissionError(
                f"refusing to commit {report.candidate.granule_id}: "
                f"status {report.status} — baseline left untouched"
            )
        c = report.candidate
        key = f"{c.track}:{c.frame}:{c.orbit_direction}"
        prev = self._baselines.get(key)
        if prev is not None:
            granule_ids = prev["granule_ids"] + [c.granule_id]
        else:
            granule_ids = [c.granule_id]
        self._baselines[key] = {
            "track": c.track,
            "frame": c.frame,
            "orbit_direction": c.orbit_direction,
            "crid": c.crid,
            "granule_ids": granule_ids,
            "last_acquisition": c.acquisition_time,
        }
        return dict(self._baselines[key])


def storm_stats(residual_field: Any) -> dict[str, float]:
    """Deterministic frame-wide storm statistics from a residual array.

    Background is the median; scale is MAD-derived sigma (robust to the very
    outliers being measured). Counts the fraction of pixels whose absolute
    residual exceeds `STORM_SIGMA_THRESHOLD` robust sigmas. Works with any
    2-D array-like (numpy arrays, nested lists); pure-stdlib fallback via
    float() conversion so the watchdog has no hard numpy dependency.

    Dual-estimator design (both thresholds identical, most-conservative
    fraction wins):

      1. Full-field median + MAD (1.4826 consistency constant) — exact for
         clean frames and contamination < ~50%. Its known failure mode: a
         one-sided burst approaching 50% of the frame drags the median to
         the burst boundary and inflates MAD, so the storm defines its own
         "background" and escapes the gate.
      2. Below-median half as the background (the noise floor for one-sided
         weather/ISM bursts): scale = MAD(lower half) * 2.5044, the Gaussian
         consistency constant for the half-conditional (MAD of the below-
         median half of a unit Gaussian is ~0.3993 sigma). Unaffected by a
         burst occupying the upper part of the frame distribution.

    storm_fraction is max(fraction_full, fraction_lower) — strictly
    conservative: the gate can only get STRONGER, never weaker, and the
    reported background_median/background_sigma always belong to the
    estimator that produced the reported fraction.
    """
    try:
        import numpy as np

        a = np.asarray(residual_field, dtype=float)
        flat = a.ravel()
    except Exception:
        flat = [float(v) for row in list(residual_field) for v in list(row)]
        a = None
        np = None

    n = len(flat)
    if n == 0:
        return {
            "n_pixels": 0.0,
            "n_exceed": 0.0,
            "storm_fraction": 0.0,
            "background_median": 0.0,
            "background_sigma": 0.0,
        }

    if np is not None:
        med = float(np.median(flat))
        mad = float(np.median(np.abs(flat - med)))
        sigma = 1.4826 * mad if mad > 0 else float(np.std(flat))
        if sigma <= 0:
            sigma = 1e-12
        exceed_full = int(np.sum(np.abs(flat - med) > STORM_SIGMA_THRESHOLD * sigma))
        # Estimator 2: below-median half as the background noise floor.
        low = flat[flat <= med]
        if low.size:
            med_low = float(np.median(low))
            mad_low = float(np.median(np.abs(low - med_low)))
            sigma_low = HALF_BACKGROUND_MAD_CONSISTENCY * mad_low if mad_low > 0 else 0.0
        else:
            med_low, sigma_low = med, 0.0
        if sigma_low <= 0:
            sigma_low = 1e-12
        exceed_low = int(np.sum(np.abs(flat - med_low) > STORM_SIGMA_THRESHOLD * sigma_low))
        # Most-conservative fraction governs; report ITS background stats.
        if exceed_low > exceed_full:
            exceed, med, sigma = exceed_low, med_low, sigma_low
        else:
            exceed = exceed_full
    else:
        s = sorted(float(v) for v in flat)
        med = s[n // 2] if n % 2 else 0.5 * (s[n // 2 - 1] + s[n // 2])
        abs_dev = sorted(abs(v - med) for v in flat)
        mad = abs_dev[n // 2] if n % 2 else 0.5 * (abs_dev[n // 2 - 1] + abs_dev[n // 2])
        mean = sum(float(v) for v in flat) / n
        var = sum((float(v) - mean) ** 2 for v in flat) / n
        sigma = 1.4826 * mad if mad > 0 else math.sqrt(var)
        if sigma <= 0:
            sigma = 1e-12
        exceed_full = sum(1 for v in flat if abs(float(v) - med) > STORM_SIGMA_THRESHOLD * sigma)
        low = sorted(v for v in flat if v <= med)
        if low:
            med_low = low[len(low) // 2] if len(low) % 2 else 0.5 * (low[len(low) // 2 - 1] + low[len(low) // 2])
            low_dev = sorted(abs(v - med_low) for v in low)
            mad_low = low_dev[len(low_dev) // 2] if len(low_dev) % 2 else 0.5 * (
                low_dev[len(low_dev) // 2 - 1] + low_dev[len(low_dev) // 2]
            )
            sigma_low = HALF_BACKGROUND_MAD_CONSISTENCY * mad_low if mad_low > 0 else 0.0
        else:
            med_low, sigma_low = med, 0.0
        if sigma_low <= 0:
            sigma_low = 1e-12
        exceed_low = sum(1 for v in flat if abs(float(v) - med_low) > STORM_SIGMA_THRESHOLD * sigma_low)
        if exceed_low > exceed_full:
            exceed, med, sigma = exceed_low, med_low, sigma_low
        else:
            exceed = exceed_full

    return {
        "n_pixels": float(n),
        "n_exceed": float(exceed),
        "storm_fraction": exceed / n,
        "background_median": med,
        "background_sigma": sigma,
    }


__all__ = [
    "AUDIT_PASS",
    "InstrumentGap",
    "FrameCandidate",
    "AuditFinding",
    "AuditReport",
    "DriftWatchdog",
    "MAX_COREG_RMS_PX",
    "MAX_STORM_PIXEL_FRACTION",
    "QUARANTINE_FRAME",
    "STORM_SIGMA_THRESHOLD",
    "storm_stats",
]
