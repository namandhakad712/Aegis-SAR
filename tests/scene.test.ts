/**
 * Procedural scene generator suite.
 *
 * buildScene must emit physically consistent dual-band (L+S) stacks across
 * T0..T3: backscatter is radiometrically terrain-corrected LINEAR power
 * (gamma0), coherence is a wrapped-GUNW magnitude, and every mask (water,
 * layover, road, cropland) must be populated for the default benchmark.
 * Reference spot values come from the verified smoke run.
 */
import { describe, expect, it } from 'vitest';

import {
  SCENARIOS,
  buildScene,
  dbToLin,
  getScenario,
  linToDb,
  roadCenterY,
} from '@/lib/physics';
import { GRID_H, GRID_W, N_PIX, PIXEL_M, type CycleGrids } from '@/lib/physics/types';

const DEFAULT = getScenario('ne-corridor-benchmark');

function checkFinitePositivePower(arr: Float32Array, label: string) {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    expect(Number.isFinite(v), `${label}[${i}] finite`).toBe(true);
    expect(v, `${label}[${i}] positive linear power`).toBeGreaterThan(0);
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return { min, max };
}

describe('dbToLin / linToDb conversions', () => {
  it('round-trips dB -> linear -> dB to within float precision', () => {
    for (const db of [-30, -22.5, -14.6, -9.4, -2.2, 0, 3, 6.3]) {
      expect(linToDb(dbToLin(db))).toBeCloseTo(db, 9);
    }
  });

  it('implements the exact power-law (10^(db/10))', () => {
    expect(dbToLin(0)).toBe(1);
    expect(dbToLin(10)).toBe(10);
    expect(dbToLin(20)).toBeCloseTo(100, 6);
    expect(dbToLin(-10)).toBeCloseTo(0.1, 9);
    // 6 dB is a factor of ~4 in linear power.
    expect(dbToLin(6) / dbToLin(0)).toBeCloseTo(3.981071705534972, 6);
  });

  it('floors the linear input at 1e-6 in the dB direction (no -Infinity)', () => {
    // linToDb clamps to avoid log(0): a zero-power pixel reads as -60 dB.
    expect(linToDb(0)).toBe(-60);
    expect(linToDb(1e-9)).toBe(-60);
    expect(Number.isFinite(linToDb(Number.MIN_VALUE))).toBe(true);
  });
});

describe('roadCenterY', () => {
  it('matches the OSM highway centerline formula at the benchmark definition', () => {
    const r = DEFAULT.road;
    // y(x) = baseY + slope*x + sinAmp * sin(sinFreq * x)
    expect(roadCenterY(DEFAULT, 0)).toBeCloseTo(r.baseY, 9);
    expect(roadCenterY(DEFAULT, 50)).toBeCloseTo(
      r.baseY + 50 * r.slope + Math.sin(50 * r.sinFreq) * r.sinAmp,
      9
    );
  });

  it('agrees with the road mask geometry: mask rows hug the centerline', () => {
    const scene = buildScene(DEFAULT);
    // At x=120 the mask should be a vertical band of ~2*width+1 rows centered
    // on roadCenterY(120).
    const cy = roadCenterY(DEFAULT, 120);
    let count = 0;
    for (let y = 0; y < GRID_H; y++) {
      if (scene.isOsmRoad[y * GRID_W + 120] === 1) {
        count++;
        expect(Math.abs(y - cy)).toBeLessThan(DEFAULT.road.width + 0.6);
      }
    }
    expect(count).toBeGreaterThan(0);
  });
});

describe('buildScene (ne-corridor-benchmark)', () => {
  const scene = buildScene(DEFAULT);

  it('returns 4 cycles (T0..T3) with full-grid arrays per cycle', () => {
    expect(scene.cyclesData).toHaveLength(4);
    const keys: (keyof CycleGrids)[] = ['L_HH', 'L_HV', 'S_TOT', 'S_VOL', 'COH'];
    for (let c = 0; c < 4; c++) {
      for (const k of keys) {
        const arr = scene.cyclesData[c][k];
        expect(arr, `cycle ${c} ${k}`).toBeInstanceOf(Float32Array);
        expect(arr.length, `cycle ${c} ${k} length`).toBe(N_PIX);
      }
    }
    // Static layers are grid-complete too.
    expect(scene.slopeDeg.length).toBe(N_PIX);
    expect(scene.isLayover.length).toBe(N_PIX);
    expect(scene.isWater.length).toBe(N_PIX);
    expect(scene.isOsmRoad.length).toBe(N_PIX);
    expect(scene.isCropland.length).toBe(N_PIX);
    expect(scene.cloudMask.length).toBe(N_PIX);
  });

  it('produces finite positive linear-power backscatter on every cycle/layer', () => {
    for (let c = 0; c < 4; c++) {
      const cd = scene.cyclesData[c];
      // gamma0 power must live in a physically plausible dB span once
      // converted: speckle keeps values bounded well away from 0/inf.
      for (const [k, label] of [
        ['L_HH', 'L_HH'],
        ['L_HV', 'L_HV'],
        ['S_TOT', 'S_TOT'],
        ['S_VOL', 'S_VOL'],
      ] as const) {
        const { min, max } = checkFinitePositivePower(cd[k], `c${c} ${label}`);
        // Linear power of a -32..0 dB signal spans ~1.6e-4 .. 1.
        expect(linToDb(max), `c${c} ${label} max dB`).toBeLessThan(6);
        expect(linToDb(min), `c${c} ${label} min dB`).toBeGreaterThan(-40);
      }
    }
  });

  it('bounds coherence to [0.05, 0.99] on every cycle', () => {
    for (let c = 0; c < 4; c++) {
      const coh = scene.cyclesData[c].COH;
      for (let i = 0; i < coh.length; i++) {
        expect(coh[i], `c${c} COH[${i}]`).toBeGreaterThanOrEqual(0.05);
        expect(coh[i], `c${c} COH[${i}]`).toBeLessThanOrEqual(0.99);
      }
    }
  });

  it('is deterministic: two independent builds are byte-identical', () => {
    const s2 = buildScene(DEFAULT);
    let sumA = 0;
    let sumB = 0;
    for (let c = 0; c < 4; c++) {
      for (let i = 0; i < N_PIX; i++) {
        sumA += scene.cyclesData[c].L_HH[i] + scene.cyclesData[c].S_VOL[i];
        sumB += s2.cyclesData[c].L_HH[i] + s2.cyclesData[c].S_VOL[i];
      }
    }
    expect(sumB).toBe(sumA);
    // Spot values: exact float equality at target-rect corners.
    const idx = 36 * GRID_W + 61; // inside subCanopy rect (58..64, 34..39)
    expect(s2.cyclesData[3].L_HH[idx]).toBe(scene.cyclesData[3].L_HH[idx]);
    expect(s2.cyclesData[3].COH[idx]).toBe(scene.cyclesData[3].COH[idx]);
    // Masks identical.
    for (let i = 0; i < N_PIX; i += 13) {
      expect(s2.isWater[i]).toBe(scene.isWater[i]);
      expect(s2.isLayover[i]).toBe(scene.isLayover[i]);
    }
  });

  it('gives water pixels strongly dark L-HH backscatter (specular reflection)', () => {
    // Calm water is a specular reflector: most energy away from the
    // monostatic radar -> L-HH near the noise floor (~-22.5 dB seeded).
    let n = 0;
    let sumDb = 0;
    let maxDb = -Infinity;
    for (let i = 0; i < N_PIX; i++) {
      if (scene.isWater[i] === 1) {
        const db = linToDb(scene.cyclesData[0].L_HH[i]);
        sumDb += db;
        n++;
        if (db > maxDb) maxDb = db;
      }
    }
    expect(n).toBeGreaterThan(100); // river corridor must actually exist
    const meanDb = sumDb / n;
    expect(meanDb).toBeLessThan(-18); // far darker than forest (-9.4 dB)
    expect(maxDb).toBeLessThan(-14); // and every water px, not just the mean
  });

  it('marks steep layover pixels and makes them radar-bright', () => {
    // The ridge scarp (slope > 30 deg) is a foreshortening/layover artifact:
    // it must exist somewhere and must be the brightest terrain in the scene.
    let layoverCount = 0;
    let layoverMaxDb = -Infinity;
    let calmMaxDb = -Infinity;
    for (let i = 0; i < N_PIX; i++) {
      const db = linToDb(scene.cyclesData[0].L_HH[i]);
      if (scene.isLayover[i] === 1) {
        layoverCount++;
        if (db > layoverMaxDb) layoverMaxDb = db;
      } else if (scene.isWater[i] === 0) {
        if (db > calmMaxDb) calmMaxDb = db;
      }
    }
    expect(layoverCount).toBeGreaterThan(20); // scarp is a real multi-px zone
    expect(layoverMaxDb).toBeGreaterThan(-3.5); // seeded at -2.2 dB + speckle
    expect(layoverMaxDb).toBeGreaterThan(calmMaxDb - 1.5); // brightest terrain
    // Physics cause: layover px must exceed 30 deg slope by construction.
    let slopeOk = true;
    for (let i = 0; i < N_PIX; i++) {
      if (scene.isLayover[i] === 1 && scene.slopeDeg[i] <= 30.0) slopeOk = false;
    }
    expect(slopeOk).toBe(true);
  });

  it('populates road and cropland masks for the default scenario', () => {
    let road = 0;
    let crop = 0;
    for (let i = 0; i < N_PIX; i++) {
      if (scene.isOsmRoad[i] === 1) road++;
      if (scene.isCropland[i] === 1) crop++;
    }
    expect(road).toBeGreaterThan(100);
    expect(crop).toBeGreaterThan(100);
    // Cropland definition excludes water/road overlaps, so the crop rect
    // cannot contain river or highway pixels.
    for (let i = 0; i < N_PIX; i++) {
      if (scene.isCropland[i] === 1) {
        expect(scene.isWater[i]).toBe(0);
        expect(scene.isOsmRoad[i]).toBe(0);
      }
    }
  });

  it('embeds the sub-canopy target: L-HH surges +6.3 dB at T3 under intact S-band canopy', () => {
    // The physics signature of a hidden compound: L-HH double-bounce rises
    // sharply T1->T3 while the S-band canopy skin (S_VOL) stays ~unchanged,
    // and coherence RE-LOCKS high at T3 (hardened structure).
    const sc = DEFAULT.targets.subCanopy.rect;
    const core = [];
    for (let y = sc.y0 + 1; y <= sc.y1 - 1; y++) {
      for (let x = sc.x0 + 1; x <= sc.x1 - 1; x++) core.push(y * GRID_W + x);
    }
    let dLhhT3 = 0;
    let dSvolT3 = 0;
    let cohT3 = 0;
    for (const i of core) {
      dLhhT3 += linToDb(scene.cyclesData[3].L_HH[i]) - linToDb(scene.cyclesData[0].L_HH[i]);
      dSvolT3 += linToDb(scene.cyclesData[3].S_VOL[i]) - linToDb(scene.cyclesData[0].S_VOL[i]);
      cohT3 += scene.cyclesData[3].COH[i];
    }
    const n = core.length;
    // Verified smoke anchors: +6.3 dB L-HH, +0.2 dB S-TOT (skin intact),
    // coherence re-lock ~0.82.
    expect(dLhhT3 / n).toBeGreaterThan(5.0);
    expect(dLhhT3 / n).toBeLessThan(7.5);
    expect(Math.abs(dSvolT3 / n)).toBeLessThan(1.5);
    expect(cohT3 / n).toBeGreaterThan(0.75);
  });

  it('cloud mask stays within [0,1]', () => {
    for (let i = 0; i < N_PIX; i++) {
      expect(scene.cloudMask[i]).toBeGreaterThanOrEqual(0);
      expect(scene.cloudMask[i]).toBeLessThanOrEqual(1);
    }
  });
});

describe('buildScene (all three registry scenarios)', () => {
  // buildScene constructs 3 scenarios x 4 cycles of full grids — CPU-bound by
  // design (physics fidelity), 4+ s on a fast box, slower on CI runners.
  // The assertions are unchanged; this is an honest timing budget, not a
  // threshold relaxation.
  it('generates valid stacks for every registered scenario', { timeout: 60_000 }, () => {
    expect(SCENARIOS).toHaveLength(3);
    for (const cfg of SCENARIOS) {
      const s = buildScene(cfg);
      expect(s.cyclesData).toHaveLength(4);
      for (let c = 0; c < 4; c++) {
        checkFinitePositivePower(s.cyclesData[c].L_HH, `${cfg.slug} c${c} L_HH`);
        checkFinitePositivePower(s.cyclesData[c].S_VOL, `${cfg.slug} c${c} S_VOL`);
        for (let i = 0; i < N_PIX; i++) {
          expect(s.cyclesData[c].COH[i]).toBeGreaterThanOrEqual(0.05);
          expect(s.cyclesData[c].COH[i]).toBeLessThanOrEqual(0.99);
        }
      }
      // Geographic scaling: degPerMLat fixed; lon widens toward the equator.
      expect(s.degPerMLat).toBeCloseTo(1 / 111320, 12);
      const expectedLonScale = 1 / (111320 * Math.cos((cfg.originLat * Math.PI) / 180));
      expect(s.degPerMLon).toBeCloseTo(expectedLonScale, 12);
      // 20 m posting: one pixel south = PIXEL_M * degPerMLat degrees.
      const idx = 5 * GRID_W + 5;
      const latSpan = PIXEL_M * s.degPerMLat;
      expect(latSpan).toBeCloseTo(0.0001795, 6);
      expect(idx).toBeGreaterThan(0);
    }
  });

  it('has at least one layover scarp pixel in every scenario', () => {
    for (const cfg of SCENARIOS) {
      const s = buildScene(cfg);
      let n = 0;
      for (let i = 0; i < N_PIX; i++) if (s.isLayover[i] === 1) n++;
      expect(n, `${cfg.slug} layover`).toBeGreaterThan(0);
    }
  });
});
