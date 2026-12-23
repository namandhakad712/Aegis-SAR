/**
 * AEGIS-SAR real-time dual-band FOPEN detection engine.
 *
 * Pipeline per evaluation (T0 -> current cycle):
 *   0. Optional stress-test injections (monsoon rain cell, S-SAR dead gap)
 *   1. Gate 1  — radar geometry & dead-range validity mask
 *   2. Gate 2  — ~2 km regional background detrend (integral-image annulus
 *                approximation) + dynamic robust OLS beta(L,S) moisture fit
 *   3. MAD Z-scoring of Z_struct (double-bounce CPR), Z_div (L - beta*S),
 *      and Z_coh (20 m GUNW coherence drop)
 *   4. Pixel classification: SUB_CANOPY_STRUCTURE vs CANOPY_CLEARING triggers
 *   5. Gate 3  — 2-cycle temporal persistence / drop->re-lock state machine
 *   6. Gate 5  — BFS connected components + morphology classification
 *   7. Ranking, confidence scoring, cue-efficiency accounting
 *
 * Pure functions throughout: identical inputs -> identical outputs on
 * client and server (verified by the vitest parity suite).
 */

import { linToDb } from './scene';
import {
  GRID_H,
  GRID_W,
  N_PIX,
  PIXEL_M,
  type Alert,
  type EngineParams,
  type EngineResult,
  type PairEvalResult,
  type RunSummary,
  type Scene,
} from './types';

/* ------------------------------------------------------------------ */
/* Regional background (annulus approximation)                         */
/* ------------------------------------------------------------------ */

/** Fast O(N) 2D integral-image local background mean over a square window. */
export function fastRegionalBg(
  arr: Float32Array,
  validMask: Uint8Array,
  radius: number
): Float32Array {
  const integral = new Float64Array((GRID_W + 1) * (GRID_H + 1));
  const countInt = new Int32Array((GRID_W + 1) * (GRID_H + 1));
  const stride = GRID_W + 1;

  for (let y = 0; y < GRID_H; y++) {
    let rowSum = 0;
    let rowCnt = 0;
    for (let x = 0; x < GRID_W; x++) {
      const i = y * GRID_W + x;
      const v = arr[i];
      if (validMask[i] && Number.isFinite(v)) {
        rowSum += v;
        rowCnt += 1;
      }
      const idx = (y + 1) * stride + (x + 1);
      integral[idx] = integral[idx - stride] + rowSum;
      countInt[idx] = countInt[idx - stride] + rowCnt;
    }
  }

  const out = new Float32Array(N_PIX);
  for (let y = 0; y < GRID_H; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(GRID_H, y + radius + 1);
    for (let x = 0; x < GRID_W; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(GRID_W, x + radius + 1);

      const sum =
        integral[y1 * stride + x1] -
        integral[y0 * stride + x1] -
        integral[y1 * stride + x0] +
        integral[y0 * stride + x0];
      const cnt =
        countInt[y1 * stride + x1] -
        countInt[y0 * stride + x1] -
        countInt[y1 * stride + x0] +
        countInt[y0 * stride + x0];

      out[y * GRID_W + x] = cnt > 0 ? sum / cnt : 0;
    }
  }
  return out;
}

/** Robust median/MAD-based Z-score array (MAD -> sigma via 1.4826). */
export function computeMadZ(arr: Float32Array, validMask: Uint8Array): Float32Array {
  const sample: number[] = [];
  for (let i = 0; i < N_PIX; i += 2) {
    if (validMask[i] && Number.isFinite(arr[i])) sample.push(arr[i]);
  }
  if (sample.length < 10) return new Float32Array(N_PIX);
  sample.sort((a, b) => a - b);
  const med = sample[sample.length >> 1];

  const absDev = new Float32Array(sample.length);
  for (let k = 0; k < sample.length; k++) absDev[k] = Math.abs(sample[k] - med);
  const absDevArr = Array.from(absDev).sort((a, b) => a - b);
  const mad = 1.4826 * absDevArr[absDevArr.length >> 1] + 1e-4;

  const z = new Float32Array(N_PIX);
  for (let i = 0; i < N_PIX; i++) {
    z[i] = validMask[i] && Number.isFinite(arr[i]) ? (arr[i] - med) / mad : 0;
  }
  return z;
}

/* ------------------------------------------------------------------ */
/* Stress-test injections (fixed physics constants)                     */
/* ------------------------------------------------------------------ */

/** ISRO S-SAR SweepSAR transmit dead-range stripe x in [98, 102]. */
const DEAD_GAP_X0 = 98;
const DEAD_GAP_X1 = 102;

/** Monsoon rain-cell Gaussian center & radii (px) with dB perturbations. */
const MONSOON = { cx: 118, cy: 76, rx: 34, ry: 28, boostL: 2.9, boostS: 3.2, cohDrop: 0.14 };

/* ------------------------------------------------------------------ */
/* Pair evaluation (T0 -> cycleIdx)                                     */
/* ------------------------------------------------------------------ */

export function evaluatePair(
  scene: Scene,
  cycleIdx: number,
  applyStress: boolean,
  params: EngineParams
): PairEvalResult {
  const { gates, thresholds, stress } = params;
  const base = scene.cyclesData[0];
  const curr = scene.cyclesData[cycleIdx];

  const valid = new Uint8Array(N_PIX);
  const deadGapMask = new Uint8Array(N_PIX);
  const rawLhh = new Float32Array(N_PIX);
  const rawLhv = new Float32Array(N_PIX);
  const rawSvol = new Float32Array(N_PIX);
  const rawCoh = new Float32Array(N_PIX);

  const dLhh = new Float32Array(N_PIX);
  const dLhv = new Float32Array(N_PIX);
  const dCPR = new Float32Array(N_PIX);
  const dStot = new Float32Array(N_PIX);
  const dSvol = new Float32Array(N_PIX);
  const dCoh = new Float32Array(N_PIX);

  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const i = y * GRID_W + x;

      // Stress test: S-SAR transmit dead-range stripe
      const isDeadGap =
        applyStress && stress.deadStripe && x >= DEAD_GAP_X0 && x <= DEAD_GAP_X1;
      deadGapMask[i] = isDeadGap ? 1 : 0;

      // Stress test: monsoon rainstorm cell (+2.9 dB L / +3.2 dB S moisture jump)
      let rainBoostL = 0;
      let rainBoostS = 0;
      let rainCohDrop = 0;
      if (applyStress && stress.monsoonRain && cycleIdx > 0) {
        const rx = (x - MONSOON.cx) / MONSOON.rx;
        const ry = (y - MONSOON.cy) / MONSOON.ry;
        const cell = Math.exp(-(rx * rx + ry * ry));
        rainBoostL = MONSOON.boostL * cell;
        rainBoostS = MONSOON.boostS * cell;
        rainCohDrop = MONSOON.cohDrop * cell;
      }

      // Gate 1: radar geometry (layover slope > 30 deg, water, dead-range stripe)
      const g1Bad = scene.isLayover[i] === 1 || scene.isWater[i] === 1 || isDeadGap;
      valid[i] = gates.g1 ? (g1Bad ? 0 : 1) : 1;

      const lhh0 = linToDb(base.L_HH[i]);
      const lhv0 = linToDb(base.L_HV[i]);
      const stot0 = linToDb(base.S_TOT[i]);
      const svol0 = linToDb(base.S_VOL[i]);

      const lhh1 = linToDb(curr.L_HH[i]) + rainBoostL;
      const lhv1 = linToDb(curr.L_HV[i]) + rainBoostL * 0.7;
      // Unmasked dead gap -> S plunges to noise floor, causing fake divergence
      const stot1 = isDeadGap ? -32.0 : linToDb(curr.S_TOT[i]) + rainBoostS;
      const svol1 = isDeadGap ? -34.0 : linToDb(curr.S_VOL[i]) + rainBoostS * 0.9;
      const coh1 = Math.max(0.05, curr.COH[i] - rainCohDrop);

      rawLhh[i] = lhh1;
      rawLhv[i] = lhv1;
      rawSvol[i] = svol1;
      rawCoh[i] = coh1;

      dLhh[i] = lhh1 - lhh0;
      dLhv[i] = lhv1 - lhv0;
      dCPR[i] = lhh1 - lhv1 - (lhh0 - lhv0);
      dStot[i] = stot1 - stot0;
      dSvol[i] = svol1 - svol0;
      dCoh[i] = base.COH[i] - coh1;
    }
  }

  // Gate 2: ~2 km regional weather & moisture detrending (radius 22 px ~ 880 m half-window)
  let detLhh = dLhh;
  let detLhv = dLhv;
  let detCPR = dCPR;
  let detStot = dStot;
  let detSvol = dSvol;
  let detCoh = dCoh;

  if (gates.g2) {
    const bgLhh = fastRegionalBg(dLhh, valid, 22);
    const bgLhv = fastRegionalBg(dLhv, valid, 22);
    const bgCPR = fastRegionalBg(dCPR, valid, 22);
    const bgStot = fastRegionalBg(dStot, valid, 22);
    const bgSvol = fastRegionalBg(dSvol, valid, 22);
    const bgCoh = fastRegionalBg(dCoh, valid, 22);

    detLhh = new Float32Array(N_PIX);
    detLhv = new Float32Array(N_PIX);
    detCPR = new Float32Array(N_PIX);
    detStot = new Float32Array(N_PIX);
    detSvol = new Float32Array(N_PIX);
    detCoh = new Float32Array(N_PIX);

    for (let i = 0; i < N_PIX; i++) {
      detLhh[i] = dLhh[i] - bgLhh[i];
      detLhv[i] = dLhv[i] - bgLhv[i];
      detCPR[i] = dCPR[i] - bgCPR[i];
      detStot[i] = dStot[i] - bgStot[i];
      detSvol[i] = dSvol[i] - bgSvol[i];
      detCoh[i] = dCoh[i] - bgCoh[i];
    }
  }

  // Dynamic robust OLS fit for beta (L-vs-S moisture sensitivity slope)
  let sumX = 0,
    sumY = 0,
    sumXX = 0,
    sumXY = 0,
    nFit = 0;
  for (let i = 0; i < N_PIX; i += 3) {
    if (!valid[i]) continue;
    const sx = detStot[i];
    const ly = detLhh[i];
    if (Math.abs(sx) < 4.5 && Math.abs(ly) < 4.5) {
      sumX += sx;
      sumY += ly;
      sumXX += sx * sx;
      sumXY += sx * ly;
      nFit++;
    }
  }
  let beta = 0.85;
  if (nFit > 50) {
    const meanX = sumX / nFit;
    const meanY = sumY / nFit;
    const cov = sumXY / nFit - meanX * meanY;
    const varX = sumXX / nFit - meanX * meanX + 1e-4;
    beta = Math.min(1.25, Math.max(0.45, cov / varX));
  }

  // Dual-band sub-canopy divergence: D_div = D_L_HH - beta * D_S_total
  const dDiv = new Float32Array(N_PIX);
  for (let i = 0; i < N_PIX; i++) {
    dDiv[i] = detLhh[i] - beta * detStot[i];
  }

  // MAD-normalized physics Z-scores
  const zCPR = computeMadZ(detCPR, valid);
  const zLhh = computeMadZ(detLhh, valid);
  const zDiv = computeMadZ(dDiv, valid);
  const zCoh = computeMadZ(detCoh, valid);

  const zStruct = new Float32Array(N_PIX);
  for (let i = 0; i < N_PIX; i++) {
    zStruct[i] = zCPR[i] + 0.5 * zLhh[i];
  }

  // Pixel-level anomaly classification (0 none, 1 sub-canopy, 2 clearing)
  const cls = new Uint8Array(N_PIX);
  const thStruct = thresholds.zStruct;
  const thDiv = thresholds.zDiv;

  for (let i = 0; i < N_PIX; i++) {
    if (!valid[i] || cycleIdx === 0) continue;

    // Gate 4: exclude known OSM highway & agricultural cropland from FOPEN alerts
    if (gates.g4 && (scene.isOsmRoad[i] === 1 || scene.isCropland[i] === 1)) continue;

    const isSubCanopy = zStruct[i] > thStruct && zDiv[i] > thDiv && Math.abs(detSvol[i]) < 1.8;
    const isClearing = detLhv[i] < -1.9 && detSvol[i] < -1.9 && (zCoh[i] > 1.8 || detLhv[i] < -3.2);

    if (isSubCanopy) cls[i] = 1;
    else if (isClearing) cls[i] = 2;
  }

  return {
    valid,
    deadGapMask,
    rawLhh,
    rawLhv,
    rawSvol,
    rawCoh,
    dDiv,
    zStruct,
    zDiv,
    zCoh,
    detLhh,
    detLhv,
    detSvol,
    beta,
    cls,
  };
}

/* ------------------------------------------------------------------ */
/* Full pipeline run: Gate 3 persistence + Gate 5 morphology            */
/* ------------------------------------------------------------------ */

export function runDetectionEngine(
  scene: Scene,
  cycle: number,
  params: EngineParams
): EngineResult {
  const tStart = Date.now();
  const { gates, thresholds } = params;

  const currEval = evaluatePair(scene, cycle, true, params);
  const prevEval = cycle >= 2 ? evaluatePair(scene, cycle - 1, false, params) : null;

  const finalCls = new Uint8Array(N_PIX);
  let rawTriggerPx = 0;
  let gate3KilledPx = 0;

  for (let i = 0; i < N_PIX; i++) {
    const c = currEval.cls[i];
    if (c === 0) continue;
    rawTriggerPx++;

    // Gate 3: multi-cycle persistence (>= 2 consecutive 12-day cycles)
    if (gates.g3 && cycle >= 2 && prevEval) {
      const p = prevEval.cls[i];
      const prevCohDrop = prevEval.zCoh[i] > 1.8 || prevEval.zStruct[i] > 1.6;
      if (p === 0 && !prevCohDrop) {
        gate3KilledPx++;
        continue;
      }
    }
    finalCls[i] = c;
  }

  // Gate 5: BFS connected-component clustering + morphology classification
  const visited = new Uint8Array(N_PIX);
  const alerts: Alert[] = [];
  let gate5KilledPx = 0;
  const minPixels = gates.g5
    ? Math.max(1, Math.round(thresholds.minAreaM2 / (PIXEL_M * PIXEL_M)))
    : 1;

  const dx8 = [-1, 0, 1, -1, 1, -1, 0, 1];
  const dy8 = [-1, -1, -1, 0, 0, 1, 1, 1];

  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const startIdx = y * GRID_W + x;
      const cType = finalCls[startIdx];
      if (cType === 0 || visited[startIdx]) continue;

      // Flood-fill cluster of matching class
      const queue: number[] = [startIdx];
      visited[startIdx] = 1;
      const pixels: number[] = [];
      let minX = x,
        maxX = x,
        minY = y,
        maxY = y;
      let sumX = 0,
        sumY = 0;
      let sumZStruct = 0,
        sumZDiv = 0,
        sumCoh = 0,
        sumDLhh = 0,
        sumDSvol = 0;

      while (queue.length > 0) {
        const cur = queue.pop() as number;
        const cx = cur % GRID_W;
        const cy = (cur / GRID_W) | 0;
        pixels.push(cur);

        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        sumX += cx;
        sumY += cy;
        sumZStruct += currEval.zStruct[cur];
        sumZDiv += currEval.zDiv[cur];
        sumCoh += currEval.rawCoh[cur];
        sumDLhh += currEval.detLhh[cur];
        sumDSvol += currEval.detSvol[cur];

        for (let d = 0; d < 8; d++) {
          const nx = cx + dx8[d];
          const ny = cy + dy8[d];
          if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) continue;
          const nIdx = ny * GRID_W + nx;
          if (!visited[nIdx] && finalCls[nIdx] === cType) {
            visited[nIdx] = 1;
            queue.push(nIdx);
          }
        }
      }

      if (pixels.length < minPixels) {
        gate5KilledPx += pixels.length;
        for (const p of pixels) finalCls[p] = 0;
        continue;
      }

      // Morphology & linear-corridor aspect check
      const bw = (maxX - minX + 1) * PIXEL_M;
      const bh = (maxY - minY + 1) * PIXEL_M;
      const diagM = Math.hypot(bw, bh);
      const areaM2 = pixels.length * PIXEL_M * PIXEL_M;
      const fillRatio = areaM2 / Math.max(1, bw * bh);

      let alertClass: Alert['alertClass'] = 'SUB_CANOPY_STRUCTURE';
      if (cType === 2) {
        // Elongated thin clearing with low bbox fill ratio -> linear corridor cut
        alertClass =
          diagM >= 180 && fillRatio < 0.42 ? 'LINEAR_CORRIDOR_CUT' : 'CANOPY_CLEARING_PAD';
      }

      const cxm = sumX / pixels.length;
      const cym = sumY / pixels.length;
      const meanZStruct = sumZStruct / pixels.length;
      const meanZDiv = sumZDiv / pixels.length;
      const meanCoh = sumCoh / pixels.length;
      const meanDLhh = sumDLhh / pixels.length;
      const meanDSvol = sumDSvol / pixels.length;

      // 4-cycle temporal profile at cluster pixels (inspector sparkline)
      const profile = scene.cyclesData.map((cd) => {
        let lhh = 0,
          svol = 0,
          coh = 0;
        for (const p of pixels) {
          lhh += linToDb(cd.L_HH[p]);
          svol += linToDb(cd.S_VOL[p]);
          coh += cd.COH[p];
        }
        return {
          lhh: lhh / pixels.length,
          svol: svol / pixels.length,
          coh: coh / pixels.length,
        };
      });

      // Construction state (drop -> re-lock detection)
      const prevCoh = cycle >= 2 ? profile[cycle - 1].coh : profile[0].coh;
      const phaseState: Alert['phaseState'] =
        meanCoh >= 0.62 && prevCoh < 0.48
          ? 'HARDENED_RELOCK'
          : meanCoh < 0.48
            ? 'ACTIVE_EARTHWORK'
            : 'PERSISTENT_ANOMALY';

      // Confidence score (0-99%)
      const rawConf =
        alertClass === 'SUB_CANOPY_STRUCTURE'
          ? 55 +
            Math.min(
              43,
              meanZStruct * 5.2 + meanZDiv * 4.5 + (phaseState === 'HARDENED_RELOCK' ? 8 : 0)
            )
          : 55 + Math.min(42, Math.abs(meanDSvol) * 6.5 + (1 - meanCoh) * 18);

      alerts.push({
        id: `CUE-${String(alerts.length + 1).padStart(2, '0')}`,
        alertClass,
        phaseState,
        confidence: Math.round(Math.min(99, Math.max(58, rawConf))),
        areaM2,
        pixelCount: pixels.length,
        bbox: { minX, minY, maxX, maxY },
        centroid: {
          px: cxm,
          py: cym,
          lat: scene.config.originLat - cym * PIXEL_M * scene.degPerMLat,
          lon: scene.config.originLon + cxm * PIXEL_M * scene.degPerMLon,
        },
        metrics: { meanZStruct, meanZDiv, meanCoh, meanDLhh, meanDSvol },
        profile,
        pixels,
      });
    }
  }

  // Rank: sub-canopy structures highest priority, then by confidence
  const priorityRank: Record<string, number> = {
    SUB_CANOPY_STRUCTURE: 3,
    LINEAR_CORRIDOR_CUT: 2,
    CANOPY_CLEARING_PAD: 1,
  };
  alerts.sort(
    (a, b) => priorityRank[b.alertClass] - priorityRank[a.alertClass] || b.confidence - a.confidence
  );
  alerts.forEach((a, idx) => (a.id = `CUE-${String(idx + 1).padStart(2, '0')}`));

  // Estimate pixels protected/masked by all active gates
  let maskedPx = gate3KilledPx + gate5KilledPx;
  for (let i = 0; i < N_PIX; i++) {
    if (gates.g1 && (scene.isLayover[i] === 1 || scene.isWater[i] === 1 || currEval.deadGapMask[i] === 1))
      maskedPx++;
    else if (gates.g4 && (scene.isOsmRoad[i] === 1 || scene.isCropland[i] === 1)) maskedPx++;
  }

  const totalCuePx = alerts.reduce((acc, a) => acc + a.pixelCount, 0);
  const cueEfficiency = Number(((1 - totalCuePx / N_PIX) * 100).toFixed(2));
  const elapsedMs = Math.max(1, Date.now() - tStart);

  return {
    ...currEval,
    finalCls,
    alerts,
    cueEfficiency,
    rejectedPx: maskedPx,
    rawTriggerPx,
    gate3KilledPx,
    gate5KilledPx,
    elapsedMs,
  };
}

/** Summarize a run for persistence / API transport. */
export function summarizeRun(
  scenarioSlug: string,
  cycle: number,
  params: EngineParams,
  result: EngineResult
): RunSummary {
  return {
    scenarioSlug,
    cycle,
    gates: params.gates,
    thresholds: params.thresholds,
    stress: params.stress,
    beta: result.beta,
    cueEfficiency: result.cueEfficiency,
    alertCount: result.alerts.length,
    elapsedMs: result.elapsedMs,
    rejectedPx: result.rejectedPx,
  };
}
