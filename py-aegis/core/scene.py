"""Deterministic dual-band SAR scene generator (v2.6 port).

Python port of src/lib/physics/scene.ts + scenarios.ts. Synthesizes
physically consistent stacks of L-band GCOV HH/HV, ISRO S-band compact-pol
Stokes g0 + Raney m-chi volume power, 20 m GUNW coherence, plus DEM
slope/layover, river, OSM road, cropland and monsoon cloud masks across 4
consecutive 12-day repeat cycles (T0..T3), with embedded civilian benchmark
targets and confounder traps.

Everything is driven by the seeded mulberry32 PRNG (core.prng) — identical
config in, identical arrays out. No unseeded randomness (spec section 0).

Only the subset of ScenarioConfig fields needed by the Sprint 3 fusion
gate is ported; the TS kernel remains the v2.6 source of truth for the UI.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

import numpy as np

from core.prng import create_smooth_noise, mulberry32_py

GRID_W = 160  # 160 px * 20 m = 3200 m East-West
GRID_H = 120  # 120 px * 20 m = 2400 m North-South
PIXEL_M = 20  # nominal L2-GCOV / GUNW wrapped posting
N_PIX = GRID_W * GRID_H

DEG_PER_M_LAT = 1.0 / 111320.0

# Stress-test injection constants (fixed physics, port of engine.ts):
# ISRO S-SAR SweepSAR transmit dead-range stripe x in [98, 102]
DEAD_GAP_X0 = 98
DEAD_GAP_X1 = 102
# Monsoon rain-cell Gaussian center & radii (px) with dB perturbations
MONSOON_CX, MONSOON_CY = 118, 76
MONSOON_RX, MONSOON_RY = 34, 28
MONSOON_BOOST_L_DB, MONSOON_BOOST_S_DB = 2.9, 3.2
MONSOON_COH_DROP = 0.14


def db_to_lin(db: float) -> float:
    return float(10.0 ** (db / 10.0))


def lin_to_db(lin: float) -> float:
    return float(10.0 * np.log10(max(lin, 1e-6)))


# ---------------------------------------------------------------------------
# Scenario configuration (subset port of types.ts ScenarioConfig)
# ---------------------------------------------------------------------------

@dataclass
class RectDef:
    x0: int
    y0: int
    x1: int
    y1: int


@dataclass
class RiverDef:
    baseY: float
    sinAmp: float
    sinFreq: float
    cosAmp: float
    cosFreq: float
    width: float


@dataclass
class RoadDef:
    baseY: float
    slope: float
    sinAmp: float
    sinFreq: float
    width: float


@dataclass
class RidgeDef:
    x: int
    y: int
    wa: float
    wb: float
    radius: float
    gateX: int
    gateY: int
    boost: float


@dataclass
class CroplandDef:
    rect: RectDef
    harvestDb: float


@dataclass
class LinearCutDef:
    x0: int
    x1: int
    baseY: float
    slope: float
    sinAmp: float
    sinFreq: float
    halfWidth: float
    progressT1: int
    progressT2Plus: int
    relockX: int


@dataclass
class TransientTrapDef:
    rect: RectDef
    activeCycle: int


@dataclass
class RoadActivityTrapDef:
    x0: int
    x1: int
    halfWidth: float
    activeFromCycle: int


@dataclass
class ScenarioConfig:
    slug: str
    name: str
    aoi_name: str
    originLat: float
    originLon: float
    seedBase: int
    terrainSeeds: dict
    ridge: RidgeDef
    river: RiverDef
    road: RoadDef
    cropland: CroplandDef
    subCanopy: RectDef
    clearingPadCx: float
    clearingPadCy: float
    clearingPadR2: float
    linearCut: LinearCutDef
    transientTrap: TransientTrapDef
    roadActivity: RoadActivityTrapDef


@dataclass
class CycleGrids:
    L_HH: np.ndarray
    L_HV: np.ndarray
    S_TOT: np.ndarray
    S_VOL: np.ndarray
    COH: np.ndarray


@dataclass
class Scene:
    config: ScenarioConfig
    degPerMLat: float
    degPerMLon: float
    slopeDeg: np.ndarray
    isLayover: np.ndarray
    isWater: np.ndarray
    isOsmRoad: np.ndarray
    isCropland: np.ndarray
    cloudMask: np.ndarray
    cyclesData: list


def road_center_y(cfg: ScenarioConfig, x: float) -> float:
    return (
        cfg.road.baseY
        + x * cfg.road.slope
        + np.sin(x * cfg.road.sinFreq) * cfg.road.sinAmp
    )


def _linear_cut_center_y(cfg: ScenarioConfig, x: float) -> float:
    t = cfg.linearCut
    return t.baseY + (x - t.x0) * t.slope + np.sin((x - t.x0) * t.sinFreq) * t.sinAmp


def ne_corridor_benchmark() -> ScenarioConfig:
    """The v2.6 'ne-corridor-benchmark' scenario (civilian Eastern
    Himalayan forestry benchmark), ported bit-exact from scenarios.ts."""
    return ScenarioConfig(
        slug="ne-corridor-benchmark",
        name="NE Corridor Benchmark",
        aoi_name="NE-CORRIDOR-BENCHMARK",
        originLat=27.424,
        originLon=93.798,
        seedBase=9000,
        terrainSeeds={"demLow": 101, "demMid": 202, "canopy": 303, "cloud": 404, "cloudDetail": 505},
        ridge=RidgeDef(x=18, y=24, wa=0.8, wb=0.6, radius=12, gateX=50, gateY=48, boost=32),
        river=RiverDef(baseY=92, sinAmp=9, sinFreq=0.055, cosAmp=5, cosFreq=0.025, width=2.3),
        road=RoadDef(baseY=108, slope=-0.36, sinAmp=4, sinFreq=0.04, width=1.8),
        cropland=CroplandDef(rect=RectDef(x0=18, y0=78, x1=44, y1=98), harvestDb=-3.4),
        subCanopy=RectDef(x0=58, y0=34, x1=64, y1=39),
        clearingPadCx=114,
        clearingPadCy=42,
        clearingPadR2=28,
        linearCut=LinearCutDef(
            x0=78, x1=122, baseY=74, slope=-0.35, sinAmp=2.1, sinFreq=0.14,
            halfWidth=1.25, progressT1=96, progressT2Plus=122, relockX=102,
        ),
        transientTrap=TransientTrapDef(rect=RectDef(x0=22, y0=54, x1=28, y1=59), activeCycle=3),
        roadActivity=RoadActivityTrapDef(x0=88, x1=94, halfWidth=2.2, activeFromCycle=2),
    )


def build_scene(cfg: ScenarioConfig) -> Scene:
    """Build the 4-cycle synthetic benchmark stack. Deterministic."""
    ts = cfg.terrainSeeds
    demLow = create_smooth_noise(GRID_W, GRID_H, 28, ts["demLow"])
    demMid = create_smooth_noise(GRID_W, GRID_H, 10, ts["demMid"])
    canopyNoise = create_smooth_noise(GRID_W, GRID_H, 7, ts["canopy"])
    cloudNoise = create_smooth_noise(GRID_W, GRID_H, 18, ts["cloud"])
    cloudDetail = create_smooth_noise(GRID_W, GRID_H, 6, ts["cloudDetail"])

    slopeDeg = np.zeros(N_PIX)
    isLayover = np.zeros(N_PIX, dtype=np.uint8)
    isWater = np.zeros(N_PIX, dtype=np.uint8)
    isOsmRoad = np.zeros(N_PIX, dtype=np.uint8)
    isCropland = np.zeros(N_PIX, dtype=np.uint8)
    cloudMask = np.zeros(N_PIX)

    ridge, river, road, cropland = cfg.ridge, cfg.river, cfg.road, cfg.cropland
    sc, lc, tt, ra = cfg.subCanopy, cfg.linearCut, cfg.transientTrap, cfg.roadActivity
    cp_cx, cp_cy, cp_r2 = cfg.clearingPadCx, cfg.clearingPadCy, cfg.clearingPadR2

    xs = np.arange(GRID_W)
    ys = np.arange(GRID_H)

    # 1) Static masks
    for y in ys:
        for x in xs:
            i = y * GRID_W + x
            ridgeDist = abs((x - ridge.x) * ridge.wa + (y - ridge.y) * ridge.wb)
            ridgeFactor = (
                (1 - ridgeDist / ridge.radius) * ridge.boost
                if (ridgeDist < ridge.radius and x < ridge.gateX and y < ridge.gateY)
                else 0.0
            )
            baseSlope = 6 + demLow[i] * 14 + demMid[i] * 6 + ridgeFactor
            slopeDeg[i] = baseSlope
            if baseSlope > 30.0:
                isLayover[i] = 1

            riverY = (
                river.baseY
                + np.sin(x * river.sinFreq) * river.sinAmp
                + np.cos(x * river.cosFreq) * river.cosAmp
            )
            if abs(y - riverY) < river.width:
                isWater[i] = 1

            rY = road_center_y(cfg, x)
            if abs(y - rY) < road.width:
                isOsmRoad[i] = 1

            cr = cropland.rect
            if (
                cr.x0 <= x <= cr.x1
                and cr.y0 <= y <= cr.y1
                and not isWater[i]
                and not isOsmRoad[i]
            ):
                isCropland[i] = 1

            cloudMask[i] = min(1.0, max(0.0, cloudNoise[i] * 0.85 + cloudDetail[i] * 0.45))

    # 2) Four cycles T0..T3
    cyclesData = []
    for c in range(4):
        rand = mulberry32_py(cfg.seedBase + c * 777)
        L_HH = np.zeros(N_PIX)
        L_HV = np.zeros(N_PIX)
        S_TOT = np.zeros(N_PIX)
        S_VOL = np.zeros(N_PIX)
        COH = np.zeros(N_PIX)

        for y in ys:
            for x in xs:
                i = y * GRID_W + x

                # Multilooked speckle (ENL ~ 12 -> std ~ 0.6 dB)
                spL1 = (rand() + rand() - 1) * 0.65
                spL2 = (rand() + rand() - 1) * 0.65
                spS1 = (rand() + rand() - 1) * 0.7
                spCoh = (rand() + rand() - 1) * 0.05

                forestVar = (canopyNoise[i] - 0.5) * 2.2
                lhhDb = -9.4 + forestVar + spL1
                lhvDb = -14.6 + forestVar * 0.9 + spL2
                stotDb = -8.2 + forestVar * 1.1 + spS1
                degPolM = 0.24 + (canopyNoise[i] - 0.5) * 0.08
                coh = 0.78 + spCoh

                if isWater[i]:
                    lhhDb = -22.5 + spL1
                    lhvDb = -27.5 + spL2
                    stotDb = -21.0 + spS1
                    degPolM = 0.85
                    coh = 0.14 + abs(spCoh)
                elif isOsmRoad[i]:
                    lhhDb = -13.5 + spL1
                    lhvDb = -21.0 + spL2
                    stotDb = -13.0 + spS1
                    degPolM = 0.75
                    coh = 0.84 + spCoh * 0.5
                elif isLayover[i]:
                    lhhDb = -2.2 + spL1 * 1.6
                    lhvDb = -9.5 + spL2 * 1.5
                    stotDb = -3.0 + spS1 * 1.5
                    degPolM = 0.6
                    coh = 0.28 + abs(spCoh)
                elif isCropland[i]:
                    harvestDrop = cropland.harvestDb if c >= 2 else 0.0
                    lhhDb = -12.0 + harvestDrop * 0.35 + spL1
                    lhvDb = -18.5 + harvestDrop * 0.4 + spL2
                    stotDb = -9.5 + harvestDrop + spS1
                    degPolM = 0.68 if c >= 2 else 0.32
                    coh = 0.34 if c == 2 else 0.65

                # 1) SUB_CANOPY_STRUCTURE under intact canopy
                if sc.x0 <= x <= sc.x1 and sc.y0 <= y <= sc.y1:
                    if c == 1:
                        lhhDb += 2.6
                        lhvDb -= 0.3
                        coh = 0.32 + spCoh
                    elif c == 2:
                        lhhDb += 5.9
                        lhvDb -= 0.5
                        stotDb += 0.25
                        coh = 0.38 + spCoh
                    elif c == 3:
                        lhhDb += 6.3
                        lhvDb -= 0.5
                        stotDb += 0.2
                        coh = 0.82 + spCoh * 0.4

                # 2) CANOPY_CLEARING_PAD
                dx, dy = x - cp_cx, y - cp_cy
                if dx * dx + dy * dy <= cp_r2:
                    if c == 1:
                        lhvDb -= 2.4
                        stotDb -= 2.6
                        degPolM = 0.48
                        coh = 0.29 + spCoh
                    elif c == 2:
                        lhhDb -= 1.6
                        lhvDb -= 5.2
                        stotDb -= 5.4
                        degPolM = 0.74
                        coh = 0.22 + spCoh
                    elif c == 3:
                        lhhDb -= 1.1
                        lhvDb -= 5.4
                        stotDb -= 5.6
                        degPolM = 0.78
                        coh = 0.67 + spCoh

                # 3) LINEAR_CORRIDOR_CUT progressing across cycles
                if lc.x0 <= x <= lc.x1 and abs(y - _linear_cut_center_y(cfg, x)) <= lc.halfWidth:
                    progress = lc.progressT1 if c == 1 else (lc.progressT2Plus if c >= 2 else 0)
                    if c >= 1 and x <= progress:
                        lhhDb -= 0.7
                        lhvDb -= 4.2
                        stotDb -= 4.4
                        degPolM = 0.68
                        coh = (0.58 if (c == 3 and x < lc.relockX) else 0.26 + spCoh)

                # 4) 1-cycle transient wind/moisture burst (Gate 3 trap)
                if (
                    tt.rect.x0 <= x <= tt.rect.x1
                    and tt.rect.y0 <= y <= tt.rect.y1
                    and c == tt.activeCycle
                ):
                    lhhDb += 4.8
                    lhvDb -= 0.2
                    coh = 0.35

                # 5) OSM road maintenance activity (Gate 4 trap)
                if (
                    ra.x0 <= x <= ra.x1
                    and abs(y - road_center_y(cfg, x)) < ra.halfWidth
                    and c >= ra.activeFromCycle
                ):
                    lhhDb += 5.4
                    coh = 0.3

                sTotLin = db_to_lin(stotDb)
                clampedM = min(0.95, max(0.05, degPolM))
                sVolLin = sTotLin * (1.0 - clampedM)

                L_HH[i] = db_to_lin(lhhDb)
                L_HV[i] = db_to_lin(lhvDb)
                S_TOT[i] = sTotLin
                S_VOL[i] = sVolLin
                COH[i] = min(0.99, max(0.05, coh))

        cyclesData.append(
            CycleGrids(L_HH=L_HH, L_HV=L_HV, S_TOT=S_TOT, S_VOL=S_VOL, COH=COH)
        )

    return Scene(
        config=cfg,
        degPerMLat=DEG_PER_M_LAT,
        degPerMLon=1.0 / (111320.0 * np.cos(np.deg2rad(cfg.originLat))),
        slopeDeg=slopeDeg,
        isLayover=isLayover,
        isWater=isWater,
        isOsmRoad=isOsmRoad,
        isCropland=isCropland,
        cloudMask=cloudMask,
        cyclesData=cyclesData,
    )


__all__ = [
    "GRID_W", "GRID_H", "PIXEL_M", "N_PIX", "DEG_PER_M_LAT",
    "DEAD_GAP_X0", "DEAD_GAP_X1",
    "MONSOON_CX", "MONSOON_CY", "MONSOON_RX", "MONSOON_RY",
    "MONSOON_BOOST_L_DB", "MONSOON_BOOST_S_DB", "MONSOON_COH_DROP",
    "db_to_lin", "lin_to_db",
    "RectDef", "RiverDef", "RoadDef", "RidgeDef", "CroplandDef", "LinearCutDef",
    "TransientTrapDef", "RoadActivityTrapDef", "ScenarioConfig", "CycleGrids", "Scene",
    "road_center_y", "ne_corridor_benchmark", "build_scene",
]
