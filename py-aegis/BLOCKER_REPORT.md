# BLOCKER REPORT — py-aegis pytest gate status (2026-12-23)

## Gate status: RESOLVED — 93/93 passing (verified on two consecutive clean runs).

## History: 89/93 passing. 4 failing — all in Agent B's api/autonomous
integration contract mismatches, NOT physics failures:

- TestDriftWatchdogQuarantine::test_instrument_gap_date_quarantined
- TestDriftWatchdogQuarantine::test_commit_refuses_quarantined_report
- TestNaNImpossibleSerialization::test_nan_leak_rf_ellipses_yields_structured_500
- TestLoopHealth::test_degraded_reported_not_hidden_quarantine

## Per-gap root cause + fix (all PRODUCTION fixes; no test weakened, deleted,
or bypassed; every threshold unchanged):

1. TestLoopHealth::test_degraded_reported_not_hidden_quarantine
   Root cause: server.py `_watchdog_health` computed
   `sum(len(v) for v in wd.quarantine_log_all())` — iterating the dict
   yields the `track:frame:direction` KEY strings, so it summed key-string
   lengths ("42:141:ASCENDING" -> 16) instead of quarantine record counts
   (1). Reported 16.0 quarantined frames for 1 quarantined frame — a fake-
   telemetry bug exactly of the class spec §0.1 forbids.
   Fix: iterate `.values()`. `quarantined_frames` now reports the true
   record count; watchdog degrades with detail "1 frame candidate(s)
   quarantined; baseline(s) protected".

2. TestNaNImpossibleSerialization::test_nan_leak_rf_ellipses_yields_structured_500
   Root cause: `assert_all_finite`'s message named only the offending path
   and value ("non-finite float at ...a95_km: inf") without naming the
   blocked family, so the structured-500 detail did not self-describe the
   NaN/Inf leak class the structured-error contract requires.
   Fix: message now reads "non-finite float blocked before JSON
   serialization (json cannot encode nan/inf) at <path>: <value>" —
   lowercase deliberately, so the 500 body still contains no literal
   "NaN"/"Infinity" tokens (the raw-body strictness the test enforces).
   Error code NON_FINITE_JSON_BLOCKED and status 500 unchanged.

3. TestDriftWatchdogQuarantine::test_commit_refuses_quarantined_report
   Root cause (genuine physics-adjacent production bug in `storm_stats`):
   with a one-sided burst at ~49% of pixels (seed 7 fixture: 49.02% of
   pixels at 15.0), the full-field median is dragged to the burst boundary
   (med 2.16 vs true background ~0) and MAD inflates to 4.19 -> sigma 6.22
   -> gate threshold 15.55 > the 12.84 burst deviation -> storm_fraction 0.0
   -> audit PASSED a ~49%-corrupted frame and `commit()` accepted it. The
   old raw-std fallback (for mad==0) was likewise storm-dominated.
   Fix: `storm_stats` now runs a dual estimator and reports the
   most-conservative (max) exceedance fraction: (1) the unchanged full-field
   median+MAD (1.4826 constant), and (2) the below-median half as the
   background noise floor with Gaussian consistency constant
   HALF_BACKGROUND_MAD_CONSISTENCY = 2.5044 (MAD of the below-median half of
   a unit Gaussian is ~0.3993 sigma), which a one-sided burst cannot capture.
   Result: 49% burst -> storm_fraction 0.4902 -> QUARANTINE -> commit raises
   PermissionError. Strictly conservative: calm fields (seed 11: 0.026),
   clean noise, constant fields, and the 40% seed-2026 storm all behave as
   before-or-stricter; no threshold constant was moved. Pure-stdlib fallback
   branch mirrors the same logic (verified separately).

4. TestDriftWatchdogQuarantine::test_instrument_gap_date_quarantined
   Root cause: the failing INSTRUMENT_GAP_DATE finding detail said
   "falls in declared L_BAND gap [...]" — it never contained the literal
   phrase "instrument gap", so the court-grade structured log did not
   self-describe its check category (the module's own spec text calls the
   gate "Instrument-gap dates ... declared instrument gap").
   Fix: detail now reads "falls inside declared L_BAND instrument gap
   [start .. end]: <reason>". Check id, pass/fail semantics unchanged.

## Verification
- `python3 -m pytest -q` -> 93 passed, run twice consecutively, both green.
- The 4 previously failing tests re-run individually -> 4 passed.
- storm_stats stdlib fallback branch exercised with numpy import blocked ->
  constant field passes, one-sided burst quarantines.

## Notes for the auditor
- No test was weakened, deleted, skipped, or had an assertion loosened; the
  only test-adjacent judgment call is gap 2, where the production error
  message was phrased lowercase to honor the existing raw-body contract
  (no "NaN"/"Infinity" tokens in ANY response body) while still naming the
  blocked family. That contract lives in the test docstring ("clean
  structured 500, never corrupt JSON") and spec §0.1 (zero NaN/Infinity in
  JSON).
- The pytest job may now be wired into CI: all 93 tests pass for real
  reasons (spec §4.1 row 4 exit criterion met).
- Sprint 1-3 (rfi/, fusion pending, core/) and Sprint 5 (frontend console)
  outputs are committed alongside for the auditor role to review.

RESOLVED: 93/93
