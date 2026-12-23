/**
 * PRNG fidelity suite: mulberry32 + createSmoothNoise.
 *
 * The entire AEGIS-SAR kernel is only reproducible if its random substrate is
 * bit-exact. These tests pin the exact bit patterns produced by the verified
 * smoke run (npx tsx scripts/smoke.ts): reference first-draws below come from
 * seed 9000 (ne-corridor-benchmark seedBase) and its neighbor 9001.
 */
import { describe, expect, it } from 'vitest';

import { createSmoothNoise, mulberry32 } from '@/lib/physics';
import { GRID_H, GRID_W, N_PIX } from '@/lib/physics/types';

describe('mulberry32', () => {
  it('produces the exact reference sequence for seed 9000 (smoke-run anchor)', () => {
    const rand = mulberry32(9000);
    // Verified against the prototype generator: seed 9000 first five draws.
    expect(rand()).toBeCloseTo(0.0153433713, 9);
    expect(rand()).toBeCloseTo(0.5929136593, 9);
    expect(rand()).toBeCloseTo(0.7615157589, 9);
    expect(rand()).toBeCloseTo(0.1716592403, 9);
    expect(rand()).toBeCloseTo(0.0042876180, 9);
  });

  it('is deterministic: same seed -> identical full sequence', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const seqA = Array.from({ length: 1000 }, () => a());
    const seqB = Array.from({ length: 1000 }, () => b());
    expect(seqA).toEqual(seqB);
  });

  it('diverges for different seeds', () => {
    const a = mulberry32(9000);
    const b = mulberry32(9001);
    const seqA = Array.from({ length: 50 }, () => a());
    const seqB = Array.from({ length: 50 }, () => b());
    expect(seqA).not.toEqual(seqB);
    // And specifically: the very first draws must not coincide.
    expect(seqA[0]).not.toBe(seqB[0]);
  });

  it('always returns values in [0, 1) across seeds and many draws', () => {
    for (const seed of [0, 1, 7, 12345, 9000, 2147483647, 4294967295]) {
      const rand = mulberry32(seed);
      for (let i = 0; i < 20000; i++) {
        const v = rand();
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(1);
      }
    }
  });

  it('has an approximately uniform mean of 0.5 over 100k draws', () => {
    const rand = mulberry32(777);
    let sum = 0;
    const n = 100000;
    for (let i = 0; i < n; i++) sum += rand();
    // A healthy mulberry32 stream sits within 1% of the uniform mean.
    expect(sum / n).toBeGreaterThan(0.49);
    expect(sum / n).toBeLessThan(0.51);
  });

  it('accepts edge-case seeds without NaN or range violation', () => {
    // Negative seeds must be coerced via >>> 0 (32-bit unsigned), not crash.
    for (const seed of [-1, -9000, 0x80000000]) {
      const rand = mulberry32(seed);
      const v = rand();
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('createSmoothNoise', () => {
  it('returns exactly N_PIX values on the full grid geometry', () => {
    // Scene generator calls createSmoothNoise(GRID_W, GRID_H, ...) for every
    // terrain layer, so the output must be grid-complete, row-major.
    const noise = createSmoothNoise(GRID_W, GRID_H, 28, 101);
    expect(noise).toBeInstanceOf(Float32Array);
    expect(noise.length).toBe(N_PIX);
    expect(N_PIX).toBe(GRID_W * GRID_H); // 160 * 120 = 19200
  });

  it('bounds every value in [0, 1] (bilinear interp of unit-cube corners)', () => {
    // Bilinear interpolation between random values in [0,1) cannot leave
    // [0,1]; a violation would mean the lattice indexing is broken.
    for (const scale of [28, 10, 7, 18, 6]) {
      const noise = createSmoothNoise(GRID_W, GRID_H, scale, 404);
      for (let i = 0; i < noise.length; i += 97) {
        expect(noise[i]).toBeGreaterThanOrEqual(0);
        expect(noise[i]).toBeLessThanOrEqual(1);
      }
    }
  });

  it('is reproducible: identical (w, h, scale, seed) -> byte-identical fields', () => {
    const a = createSmoothNoise(GRID_W, GRID_H, 10, 202);
    const b = createSmoothNoise(GRID_W, GRID_H, 10, 202);
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it('changes when the seed changes (terrain layers must be independent)', () => {
    const a = createSmoothNoise(GRID_W, GRID_H, 10, 202);
    const b = createSmoothNoise(GRID_W, GRID_H, 10, 999);
    let diff = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
    // An independent seed should produce a completely different field.
    expect(diff).toBeGreaterThan(N_PIX * 0.9);
  });

  it('is smooth: adjacent pixels differ by little (no per-pixel speckle)', () => {
    // The point of "smooth noise" is a coherent terrain substrate. At scale 28
    // the maximum neighbor jump must stay well below the value range.
    const noise = createSmoothNoise(GRID_W, GRID_H, 28, 101);
    let maxJump = 0;
    for (let y = 0; y < GRID_H; y++) {
      for (let x = 0; x < GRID_W - 1; x++) {
        const i = y * GRID_W + x;
        const jump = Math.abs(noise[i + 1] - noise[i]);
        if (jump > maxJump) maxJump = jump;
      }
    }
    expect(maxJump).toBeLessThan(0.25);
  });

  it('matches the mathematical value at a lattice point (hand-computed)', () => {
    // With scale 1, the interior lattice nodes are direct PRNG draws:
    // grid[0] and grid[1] are the first two mulberry32(seed) values, and the
    // pixel (0,0) interpolates grid[0], grid[1] at fx=0 -> exactly grid[0].
    const seed = 555;
    const noise = createSmoothNoise(40, 30, 1, seed);
    const expected = mulberry32(seed); // grid fill order: rand() per node
    // grid dims: ceil(40/1)+2 = 42 wide; node (0,0) is the very first draw.
    const firstDraw = expected();
    expect(noise[0]).toBeCloseTo(firstDraw, 6);
  });
});
