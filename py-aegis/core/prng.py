"""Deterministic PRNG (mulberry32) + smooth value noise.

Python port of the v2.6 TypeScript kernel (src/lib/physics/prng.ts), kept
bit-exact so the deterministic scene generator reproduces the same fixture
scenes as the browser/Node engines (spec section 4.1 Sprint 3: seeded PRNG
only — no unseeded randomness, no Math.random).
"""

from __future__ import annotations

import numpy as np


def mulberry32_py(seed: int):
    """Pure-Python mulberry32 with explicit 32-bit masking (reference port)."""
    state = seed & 0xFFFFFFFF

    def rand() -> float:
        nonlocal state
        state = (state + 0x6D2B79F5) & 0xFFFFFFFF
        t = state
        t = ((t ^ (t >> 15)) * (t | 1)) & 0xFFFFFFFF
        t = (t ^ (t + ((t ^ (t >> 7)) * (t | 61)))) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0

    return rand


def mulberry32_arr(seed: int, n: int) -> np.ndarray:
    """Vectorized mulberry32: n draws as float64 array (identical stream
    to repeated mulberry32_py(seed)() calls)."""
    out = np.empty(n, dtype=np.float64)
    s = seed & 0xFFFFFFFF
    for i in range(n):
        s = (s + 0x6D2B79F5) & 0xFFFFFFFF
        t = s
        t = ((t ^ (t >> 15)) * (t | 1)) & 0xFFFFFFFF
        t = (t ^ (t + ((t ^ (t >> 7)) * (t | 61)))) & 0xFFFFFFFF
        out[i] = ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0
    return out


def create_smooth_noise(w: int, h: int, scale: float, seed: int) -> np.ndarray:
    """Smooth bilinear value noise on an arbitrary lattice (port of the
    TS createSmoothNoise). Returns a FLAT (w*h,) float64 array in [0, 1),
    indexed like the TS kernel: noise[i] with i = y*w + x."""
    gw = int(np.ceil(w / scale)) + 2
    gh = int(np.ceil(h / scale)) + 2
    grid = mulberry32_arr(seed, gw * gh).reshape(gh, gw)

    # Bilinear interpolation with smoothstep weights.
    out = np.empty((h, w), dtype=np.float64)
    for y in range(h):
        gy = y / scale
        y0 = int(np.floor(gy))
        fy = gy - y0
        sy = fy * fy * (3 - 2 * fy)
        for x in range(w):
            gx = x / scale
            x0 = int(np.floor(gx))
            fx = gx - x0
            sx = fx * fx * (3 - 2 * fx)
            n00 = grid[y0, x0]
            n10 = grid[y0, x0 + 1]
            n01 = grid[y0 + 1, x0]
            n11 = grid[y0 + 1, x0 + 1]
            nx0 = n00 + (n10 - n00) * sx
            nx1 = n01 + (n11 - n01) * sx
            out[y, x] = nx0 + (nx1 - nx0) * sy
    return out.reshape(-1)


__all__ = ["mulberry32_py", "mulberry32_arr", "create_smooth_noise"]
