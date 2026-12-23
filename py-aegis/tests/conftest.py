"""Pytest fixtures for the Sprint-4 verification gate (spec §4.1).

Adds the package root (`py-aegis/`) to sys.path so subpackages import as
top-level (the directory name contains a hyphen and cannot be a package).

All scenes are CIVILIAN, deterministic (seeded PRNG via numpy default_rng),
and contain no real military coordinates (spec §0.6). "NISAR-like" granule
ids and coordinates are synthetic fixtures for the Shiraz-style open-science
construction-site proxy described in the spec.
"""

from __future__ import annotations

import datetime as dt
import sys
from pathlib import Path

import pytest

PY_AEGIS_ROOT = Path(__file__).resolve().parents[1]
if str(PY_AEGIS_ROOT) not in sys.path:
    sys.path.insert(0, str(PY_AEGIS_ROOT))

# Deterministic scenario clock: every fixture timestamp derives from this.
SCENARIO_NOW = dt.datetime(2026, 12, 23, 12, 0, tzinfo=dt.timezone.utc)

# Civilian proxy AOI: an agricultural-region construction site proxy.
AOI_LON = 48.5120
AOI_LAT = 30.4120


def hours(n: float) -> dt.timedelta:
    return dt.timedelta(hours=n)


def at(days_offset: float, hour: int = 10) -> dt.datetime:
    """Acquisition timestamp: SCENARIO_NOW minus `days_offset` days."""
    return (SCENARIO_NOW - dt.timedelta(days=days_offset)).replace(
        hour=hour, minute=0, second=0
    )
