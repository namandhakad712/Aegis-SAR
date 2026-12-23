/**
 * Benchmark scenario registry.
 *
 * SCENARIOS[0] (`ne-corridor-benchmark`) is a bit-exact replica of the
 * original AEGIS-SAR v2.6 single-file prototype scene (Eastern Himalayan
 * forestry benchmark). Two additional civilian dual-use benchmark sectors
 * exercise the same physics under different terrain and target layouts.
 *
 * These definitions are the single source of truth: the database is seeded
 * from them (prisma/seed.ts) and the client/server engines both consume
 * them through getScenario(slug).
 */

import type { ScenarioConfig } from './types';

export const SCENARIOS: ScenarioConfig[] = [
  {
    slug: 'ne-corridor-benchmark',
    name: 'NE Corridor Benchmark',
    description:
      'Neutral Eastern Himalayan forestry benchmark: forested ridge, river corridor, OSM highway, seasonal cropland. Concealed sub-canopy compound, helipad clearing, and border track cut evolve across T0-T3.',
    aoiName: 'NE-CORRIDOR-BENCHMARK',
    track: '042',
    frame: '088',
    originLat: 27.424,
    originLon: 93.798,
    seedBase: 9000,
    terrainSeeds: { demLow: 101, demMid: 202, canopy: 303, cloud: 404, cloudDetail: 505 },
    ridge: { x: 18, y: 24, wa: 0.8, wb: 0.6, radius: 12, gateX: 50, gateY: 48, boost: 32 },
    river: { baseY: 92, sinAmp: 9, sinFreq: 0.055, cosAmp: 5, cosFreq: 0.025, width: 2.3 },
    road: { baseY: 108, slope: -0.36, sinAmp: 4, sinFreq: 0.04, width: 1.8 },
    cropland: {
      rect: { x0: 18, y0: 78, x1: 44, y1: 98 },
      harvestDb: -3.4,
    },
    targets: {
      subCanopy: { rect: { x0: 58, y0: 34, x1: 64, y1: 39 } },
      clearingPad: { circle: { cx: 114, cy: 42, r2: 28 } },
      linearCut: {
        x0: 78,
        x1: 122,
        baseY: 74,
        slope: -0.35,
        sinAmp: 2.1,
        sinFreq: 0.14,
        halfWidth: 1.25,
        progressT1: 96,
        progressT2Plus: 122,
        relockX: 102,
      },
      transientTrap: { rect: { x0: 22, y0: 54, x1: 28, y1: 59 }, activeCycle: 3 },
      roadActivity: { x0: 88, x1: 94, halfWidth: 2.2, activeFromCycle: 2 },
    },
  },
  {
    slug: 'sahyadri-hydro-pad',
    name: 'Sahyadri Hydro Pad',
    description:
      'Western Ghats civilian dual-use benchmark: hydro substation pad under intact canopy, plantation clearing, and hill-track extension beneath persistent monsoon cloud deck.',
    aoiName: 'SAHYADRI-HYDRO-PAD',
    track: '087',
    frame: '121',
    originLat: 13.612,
    originLon: 75.214,
    seedBase: 5000,
    terrainSeeds: { demLow: 7101, demMid: 7202, canopy: 7303, cloud: 7404, cloudDetail: 7505 },
    ridge: { x: 24, y: 22, wa: 0.75, wb: 0.65, radius: 14, gateX: 60, gateY: 55, boost: 34 },
    river: { baseY: 104, sinAmp: 7, sinFreq: 0.045, cosAmp: 4, cosFreq: 0.02, width: 2.1 },
    road: { baseY: 18, slope: 0.22, sinAmp: 3, sinFreq: 0.05, width: 1.8 },
    cropland: {
      rect: { x0: 100, y0: 70, x1: 142, y1: 92 },
      harvestDb: -3.1,
    },
    targets: {
      subCanopy: { rect: { x0: 60, y0: 80, x1: 66, y1: 85 } },
      clearingPad: { circle: { cx: 38, cy: 72, r2: 42 } },
      linearCut: {
        x0: 78,
        x1: 134,
        baseY: 52,
        slope: 0.22,
        sinAmp: 1.8,
        sinFreq: 0.12,
        halfWidth: 1.35,
        progressT1: 104,
        progressT2Plus: 134,
        relockX: 112,
      },
      transientTrap: { rect: { x0: 122, y0: 24, x1: 128, y1: 29 }, activeCycle: 3 },
      roadActivity: { x0: 58, x1: 64, halfWidth: 2.2, activeFromCycle: 2 },
    },
  },
  {
    slug: 'monsoon-delta-basin',
    name: 'Monsoon Delta Basin',
    description:
      'Brahmaputra-adjacent floodplain benchmark: wide river, paddy cropland belt, and a concealed riverine staging compound. Harshest monsoon + harvest confounder environment.',
    aoiName: 'MONSOON-DELTA-BASIN',
    track: '118',
    frame: '044',
    originLat: 26.902,
    originLon: 94.206,
    seedBase: 6100,
    terrainSeeds: { demLow: 8101, demMid: 8202, canopy: 8303, cloud: 8404, cloudDetail: 8505 },
    ridge: { x: 140, y: 18, wa: 0.85, wb: 0.55, radius: 12, gateX: 158, gateY: 42, boost: 33 },
    river: { baseY: 60, sinAmp: 11, sinFreq: 0.05, cosAmp: 6, cosFreq: 0.03, width: 3.2 },
    road: { baseY: 108, slope: -0.3, sinAmp: 3.5, sinFreq: 0.045, width: 1.9 },
    cropland: {
      rect: { x0: 20, y0: 76, x1: 92, y1: 112 },
      harvestDb: -3.8,
    },
    targets: {
      subCanopy: { rect: { x0: 100, y0: 26, x1: 106, y1: 31 } },
      clearingPad: { circle: { cx: 134, cy: 86, r2: 40 } },
      linearCut: {
        x0: 30,
        x1: 90,
        baseY: 34,
        slope: 0.2,
        sinAmp: 2.0,
        sinFreq: 0.11,
        halfWidth: 1.3,
        progressT1: 70,
        progressT2Plus: 90,
        relockX: 76,
      },
      transientTrap: { rect: { x0: 110, y0: 104, x1: 116, y1: 109 }, activeCycle: 3 },
      roadActivity: { x0: 48, x1: 54, halfWidth: 2.4, activeFromCycle: 2 },
    },
  },
];

export function getScenario(slug: string): ScenarioConfig {
  const s = SCENARIOS.find((sc) => sc.slug === slug);
  if (!s) throw new Error(`Unknown scenario slug: ${slug}`);
  return s;
}

export function scenarioList() {
  return SCENARIOS.map((s) => ({
    slug: s.slug,
    name: s.name,
    description: s.description,
    aoiName: s.aoiName,
    track: s.track,
    frame: s.frame,
    originLat: s.originLat,
    originLon: s.originLon,
  }));
}
