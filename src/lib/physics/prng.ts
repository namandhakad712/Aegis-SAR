/**
 * Deterministic PRNG (mulberry32) + value-noise field generator.
 * Bit-exact port of the AEGIS-SAR prototype generator so every scenario
 * is fully reproducible across client, server, and tests.
 */

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth bilinear value noise on an arbitrary (w, h, scale, seed) lattice. */
export function createSmoothNoise(
  w: number,
  h: number,
  scale: number,
  seed: number
): Float32Array {
  const rand = mulberry32(seed);
  const gw = Math.ceil(w / scale) + 2;
  const gh = Math.ceil(h / scale) + 2;
  const grid = new Float32Array(gw * gh);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();

  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const gy = y / scale;
    const y0 = Math.floor(gy);
    const fy = gy - y0;
    const sy = fy * fy * (3 - 2 * fy);
    for (let x = 0; x < w; x++) {
      const gx = x / scale;
      const x0 = Math.floor(gx);
      const fx = gx - x0;
      const sx = fx * fx * (3 - 2 * fx);

      const n00 = grid[y0 * gw + x0];
      const n10 = grid[y0 * gw + (x0 + 1)];
      const n01 = grid[(y0 + 1) * gw + x0];
      const n11 = grid[(y0 + 1) * gw + (x0 + 1)];

      const nx0 = n00 + (n10 - n00) * sx;
      const nx1 = n01 + (n11 - n01) * sx;
      out[y * w + x] = nx0 + (nx1 - nx0) * sy;
    }
  }
  return out;
}
