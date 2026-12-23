/**
 * Procedural dual-band SAR scene generator.
 *
 * Synthesizes physically consistent stacks of:
 *  - L-band GCOV co-pol (HHHH) / cross-pol (HVHV) linear power gamma0
 *  - ISRO S-band Compact-Pol Stokes g0 + Raney m-chi upper-canopy volume P_v
 *  - 20 m GUNW wrappedInterferogram coherence magnitude
 *  - DEM slope / layover, river & OSM road masks, seasonal cropland,
 *    and a monsoon optical cloud deck
 * across 4 consecutive 12-day repeat cycles (T0..T3), with embedded
 * benchmark targets and confounder traps.
 */

import { createSmoothNoise, mulberry32 } from './prng';
import {
  GRID_H,
  GRID_W,
  N_PIX,
  PIXEL_M,
  type ScenarioConfig,
  type Scene,
} from './types';

export function dbToLin(db: number): number {
  return Math.pow(10, db / 10);
}

export function linToDb(lin: number): number {
  return 10 * Math.log10(Math.max(lin, 1e-6));
}

/** Road centerline y(x) for a scenario's OSM highway definition. */
export function roadCenterY(cfg: ScenarioConfig, x: number): number {
  return cfg.road.baseY + x * cfg.road.slope + Math.sin(x * cfg.road.sinFreq) * cfg.road.sinAmp;
}

/** Linear corridor cut centerline y(x). */
function linearCutCenterY(cfg: ScenarioConfig, x: number): number {
  const t = cfg.targets.linearCut;
  return t.baseY + (x - t.x0) * t.slope + Math.sin((x - t.x0) * t.sinFreq) * t.sinAmp;
}

/**
 * Builds the 4-cycle synthetic NISAR dual-band benchmark stack.
 * Deterministic: identical config in -> identical Float32Arrays out.
 */
export function buildScene(cfg: ScenarioConfig): Scene {
  const ts = cfg.terrainSeeds;
  const demLow = createSmoothNoise(GRID_W, GRID_H, 28, ts.demLow);
  const demMid = createSmoothNoise(GRID_W, GRID_H, 10, ts.demMid);
  const canopyNoise = createSmoothNoise(GRID_W, GRID_H, 7, ts.canopy);
  const cloudNoise = createSmoothNoise(GRID_W, GRID_H, 18, ts.cloud);
  const cloudDetail = createSmoothNoise(GRID_W, GRID_H, 6, ts.cloudDetail);

  const slopeDeg = new Float32Array(N_PIX);
  const isLayover = new Uint8Array(N_PIX);
  const isWater = new Uint8Array(N_PIX);
  const isOsmRoad = new Uint8Array(N_PIX);
  const isCropland = new Uint8Array(N_PIX);
  const cloudMask = new Float32Array(N_PIX);

  const { ridge, river, road, cropland } = cfg;
  const sc = cfg.targets.subCanopy.rect;
  const cp = cfg.targets.clearingPad.circle;
  const lc = cfg.targets.linearCut;
  const tt = cfg.targets.transientTrap.rect;
  const ra = cfg.targets.roadActivity;

  const isTargetSubCanopy = (x: number, y: number) =>
    x >= sc.x0 && x <= sc.x1 && y >= sc.y0 && y <= sc.y1;

  const isTargetClearingPad = (x: number, y: number) => {
    const dx = x - cp.cx;
    const dy = y - cp.cy;
    return dx * dx + dy * dy <= cp.r2;
  };

  const isTargetLinearCut = (x: number, y: number) => {
    if (x < lc.x0 || x > lc.x1) return false;
    return Math.abs(y - linearCutCenterY(cfg, x)) <= lc.halfWidth;
  };

  const isTransientTrap = (x: number, y: number) =>
    x >= tt.x0 && x <= tt.x1 && y >= tt.y0 && y <= tt.y1;

  const isRoadActivityTrap = (x: number, y: number) =>
    x >= ra.x0 && x <= ra.x1 && Math.abs(y - roadCenterY(cfg, x)) < ra.halfWidth;

  // 1. Topography, steep layover scarp, river, highway, cropland, cloud deck
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const i = y * GRID_W + x;

      const ridgeDist = Math.abs((x - ridge.x) * ridge.wa + (y - ridge.y) * ridge.wb);
      const ridgeFactor =
        ridgeDist < ridge.radius && x < ridge.gateX && y < ridge.gateY
          ? (1 - ridgeDist / ridge.radius) * ridge.boost
          : 0;
      const baseSlope = 6 + demLow[i] * 14 + demMid[i] * 6 + ridgeFactor;
      slopeDeg[i] = baseSlope;
      if (baseSlope > 30.0) isLayover[i] = 1;

      const riverY = river.baseY + Math.sin(x * river.sinFreq) * river.sinAmp + Math.cos(x * river.cosFreq) * river.cosAmp;
      if (Math.abs(y - riverY) < river.width) isWater[i] = 1;

      const rY = roadCenterY(cfg, x);
      if (Math.abs(y - rY) < road.width) isOsmRoad[i] = 1;

      const cr = cropland.rect;
      if (x >= cr.x0 && x <= cr.x1 && y >= cr.y0 && y <= cr.y1 && !isWater[i] && !isOsmRoad[i]) {
        isCropland[i] = 1;
      }

      cloudMask[i] = Math.min(1, Math.max(0, cloudNoise[i] * 0.85 + cloudDetail[i] * 0.45));
    }
  }

  // 2. Synthesize 4 cycles (T0..T3) of dual-band stacks
  const cyclesData = [];
  for (let c = 0; c < 4; c++) {
    const rand = mulberry32(cfg.seedBase + c * 777);
    const L_HH = new Float32Array(N_PIX);
    const L_HV = new Float32Array(N_PIX);
    const S_TOT = new Float32Array(N_PIX);
    const S_VOL = new Float32Array(N_PIX);
    const COH = new Float32Array(N_PIX);

    for (let y = 0; y < GRID_H; y++) {
      for (let x = 0; x < GRID_W; x++) {
        const i = y * GRID_W + x;

        // Realistic multilooked speckle (ENL ~ 12 -> std ~ 0.6 dB)
        const spL1 = (rand() + rand() - 1) * 0.65;
        const spL2 = (rand() + rand() - 1) * 0.65;
        const spS1 = (rand() + rand() - 1) * 0.7;
        const spCoh = (rand() + rand() - 1) * 0.05;

        // Base dense-forest scattering signatures
        const forestVar = (canopyNoise[i] - 0.5) * 2.2;
        let lhhDb = -9.4 + forestVar + spL1;
        let lhvDb = -14.6 + forestVar * 0.9 + spL2;
        let stotDb = -8.2 + forestVar * 1.1 + spS1;
        let degPolM = 0.24 + (canopyNoise[i] - 0.5) * 0.08; // low m in dense canopy -> high P_v
        let coh = 0.78 + spCoh;

        // Terrain / landcover modifiers
        if (isWater[i]) {
          lhhDb = -22.5 + spL1;
          lhvDb = -27.5 + spL2;
          stotDb = -21.0 + spS1;
          degPolM = 0.85;
          coh = 0.14 + Math.abs(spCoh);
        } else if (isOsmRoad[i]) {
          lhhDb = -13.5 + spL1;
          lhvDb = -21.0 + spL2;
          stotDb = -13.0 + spS1;
          degPolM = 0.75;
          coh = 0.84 + spCoh * 0.5;
        } else if (isLayover[i]) {
          // Bright topographic foreshortening / layover artifact
          lhhDb = -2.2 + spL1 * 1.6;
          lhvDb = -9.5 + spL2 * 1.5;
          stotDb = -3.0 + spS1 * 1.5;
          degPolM = 0.6;
          coh = 0.28 + Math.abs(spCoh);
        } else if (isCropland[i]) {
          // Seasonal crop harvest between T1 and T2 (strong S drop, mild L change)
          const harvestDrop = c >= 2 ? cropland.harvestDb : 0;
          lhhDb = -12.0 + harvestDrop * 0.35 + spL1;
          lhvDb = -18.5 + harvestDrop * 0.4 + spL2;
          stotDb = -9.5 + harvestDrop + spS1;
          degPolM = c >= 2 ? 0.68 : 0.32;
          coh = c === 2 ? 0.34 : 0.65;
        }

        // --- Embedded benchmark targets (T1 -> T3 evolution) ---

        // 1) SUB_CANOPY_STRUCTURE: built UNDER intact tree cover
        if (isTargetSubCanopy(x, y)) {
          if (c === 1) {
            // Understory prep & rebar/foundation staging
            lhhDb += 2.6;
            lhvDb -= 0.3;
            // S-band canopy skin barely moves (+-0.2 dB)
            coh = 0.32 + spCoh;
          } else if (c === 2) {
            // Corrugated steel roof + concrete walls -> huge L-HH double-bounce surge
            lhhDb += 5.9;
            lhvDb -= 0.5;
            stotDb += 0.25; // canopy intact overhead
            coh = 0.38 + spCoh;
          } else if (c === 3) {
            // Hardened structure -> coherence RE-LOCKS high, L-HH stays +6.3 dB
            lhhDb += 6.3;
            lhvDb -= 0.5;
            stotDb += 0.2;
            coh = 0.82 + spCoh * 0.4;
          }
        }

        // 2) CANOPY_CLEARING_PAD: full canopy clearing for helipad/staging
        if (isTargetClearingPad(x, y)) {
          if (c === 1) {
            lhvDb -= 2.4;
            stotDb -= 2.6;
            degPolM = 0.48;
            coh = 0.29 + spCoh;
          } else if (c === 2) {
            lhhDb -= 1.6;
            lhvDb -= 5.2;
            stotDb -= 5.4;
            degPolM = 0.74;
            coh = 0.22 + spCoh;
          } else if (c === 3) {
            lhhDb -= 1.1;
            lhvDb -= 5.4;
            stotDb -= 5.6;
            degPolM = 0.78;
            coh = 0.67 + spCoh; // stabilized gravel/concrete pad
          }
        }

        // 3) LINEAR_CORRIDOR_CUT: narrow mountain track progressing across cycles
        if (isTargetLinearCut(x, y)) {
          const progress = c === 1 ? lc.progressT1 : c >= 2 ? lc.progressT2Plus : 0;
          if (c >= 1 && x <= progress) {
            lhhDb -= 0.7;
            lhvDb -= 4.2;
            stotDb -= 4.4;
            degPolM = 0.68;
            coh = c === 3 && x < lc.relockX ? 0.58 : 0.26 + spCoh;
          }
        }

        // 4) Confounder trap: 1-cycle transient wind/moisture burst
        //    (fresh single-cycle burst on its configured cycle; Gate 3 must kill it)
        if (isTransientTrap(x, y) && c === cfg.targets.transientTrap.activeCycle) {
          lhhDb += 4.8;
          lhvDb -= 0.2;
          coh = 0.35;
        }

        // 5) Confounder trap: maintenance on the existing OSM road (Gate 4 suppresses)
        if (isRoadActivityTrap(x, y) && c >= ra.activeFromCycle) {
          lhhDb += 5.4;
          coh = 0.3;
        }

        // Convert to physical linear GCOV power + compact-pol Stokes m-chi
        const sTotLin = dbToLin(stotDb);
        const clampedM = Math.min(0.95, Math.max(0.05, degPolM));
        const sVolLin = sTotLin * (1.0 - clampedM); // Raney m-chi volume power P_v

        L_HH[i] = dbToLin(lhhDb);
        L_HV[i] = dbToLin(lhvDb);
        S_TOT[i] = sTotLin;
        S_VOL[i] = sVolLin;
        COH[i] = Math.min(0.99, Math.max(0.05, coh));
      }
    }

    cyclesData.push({ L_HH, L_HV, S_TOT, S_VOL, COH });
  }

  return {
    config: cfg,
    degPerMLat: 1 / 111320,
    degPerMLon: 1 / (111320 * Math.cos((cfg.originLat * Math.PI) / 180)),
    slopeDeg,
    isLayover,
    isWater,
    isOsmRoad,
    isCropland,
    cloudMask,
    cyclesData,
  };
}
