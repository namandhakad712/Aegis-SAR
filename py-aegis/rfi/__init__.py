"""rfi — AEGIS-SAR v3.0 Channel 1: passive dual-band RF/ELINT cueing.

Schema-safe NISAR L1_RSLC / ISRO S-SAR RFI extraction, multi-pass bearing
triangulation with honest GDOP covariance, and physical band attribution.

Operational tempo (spec section 0 / section 2): NISAR L1/L2 products arrive
36-72 h after imaging (< 12 h urgent) on a 12-day exact repeat cycle
(~6-day Asc+Desc combinatorics). This module supports STRATEGIC
PATTERN-OF-LIFE / EOB analysis, not any faster-tempo mission.
"""

from rfi.rslc_rfi_extractor import (
    BandAttribution,
    ExtractionReport,
    LineOfBearing,
    RslcRfiExtractor,
    SsarNoiseFloorResult,
    schema_resolve,
)
from rfi.bearing_triangulator import (
    BearingTriangulator,
    CepResult,
    EllipseResult,
    EmitterFix,
    HypothesisResult,
)

__all__ = [
    "BandAttribution",
    "ExtractionReport",
    "LineOfBearing",
    "RslcRfiExtractor",
    "SsarNoiseFloorResult",
    "schema_resolve",
    "BearingTriangulator",
    "CepResult",
    "EllipseResult",
    "EmitterFix",
    "HypothesisResult",
]
