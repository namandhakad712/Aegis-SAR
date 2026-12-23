/**
 * AEGIS-SAR Physics Kernel — Type Contracts
 * Dual-Band (L+S) FOPEN Tip-and-Cue detection engine.
 *
 * Grid geometry mirrors NISAR L2-GCOV / GUNW wrapped-interferogram 20 m posting.
 * All backscatter arrays are radiometrically terrain-corrected LINEAR power
 * (gamma0); dB conversion happens only after spatial multilooking.
 */

export const GRID_W = 160; // 160 px * 20 m = 3,200 m East-West
export const GRID_H = 120; // 120 px * 20 m = 2,400 m North-South
export const PIXEL_M = 20; // Nominal L2-GCOV / GUNW wrapped posting
export const N_PIX = GRID_W * GRID_H;

/* ------------------------------------------------------------------ */
/* Cycle stack metadata (12-day NISAR repeat orbit)                    */
/* ------------------------------------------------------------------ */

export interface CycleMeta {
  id: number;
  code: string;
  date: string;
  label: string;
  desc: string;
}

export const CYCLES: CycleMeta[] = [
  {
    id: 0,
    code: 'T0',
    date: '2026-11-06',
    label: 'Baseline',
    desc: 'T0 (2026-11-06): Validated baseline pass (CRID P05036 + S2 P00500). Undisturbed forested ridge, river corridor, and known highway.',
  },
  {
    id: 1,
    code: 'T1',
    date: '2026-11-18',
    label: 'Prep +12d',
    desc: 'T1 (2026-11-18): Early earthmoving begins (coherence drops). Includes a 1-cycle transient SW wind/moisture burst to test Gate 3 persistence.',
  },
  {
    id: 2,
    code: 'T2',
    date: '2026-11-30',
    label: 'Build +24d',
    desc: 'T2 (2026-11-30): Sub-canopy metallic/concrete compound erected UNDER intact trees (L-HH surges +6 dB, S-Vol unchanged). Pad & road cut expand.',
  },
  {
    id: 3,
    code: 'T3',
    date: '2026-12-12',
    label: 'Relock +36d',
    desc: 'T3 (2026-12-12): Hardened phase! Sub-canopy structure coherence RE-LOCKS (rho -> 0.81) while double-bounce stays elevated. Full tip-and-cue lock.',
  },
];

/* ------------------------------------------------------------------ */
/* Sensor layers                                                       */
/* ------------------------------------------------------------------ */

export type LayerId =
  | 'FUSED_ISR'
  | 'L_GCOV_HH'
  | 'L_GCOV_HV'
  | 'S_MCHI_VOL'
  | 'GUNW_COH_20M'
  | 'Z_DIVERGENCE'
  | 'OPTICAL_CLOUD';

export interface LayerMeta {
  id: LayerId;
  name: string;
  sub: string;
}

export const LAYERS: LayerMeta[] = [
  { id: 'FUSED_ISR', name: 'Fused L+S ISR', sub: 'Tactical Composite' },
  { id: 'L_GCOV_HH', name: 'ASF L-Band HH', sub: 'Canopy Penetrating' },
  { id: 'L_GCOV_HV', name: 'ASF L-Band HV', sub: 'Woody Volume' },
  { id: 'S_MCHI_VOL', name: 'ISRO S-Band m-chi', sub: 'Upper Canopy Skin' },
  { id: 'GUNW_COH_20M', name: '20m Coherence rho', sub: 'Wrapped GUNW' },
  { id: 'Z_DIVERGENCE', name: 'D(L - bS) Physics', sub: 'Sub-Canopy Score' },
  { id: 'OPTICAL_CLOUD', name: 'Optical (Clouded)', sub: '92% Monsoon Block' },
];

/* ------------------------------------------------------------------ */
/* Detection engine configuration                                      */
/* ------------------------------------------------------------------ */

export interface GatesConfig {
  /** Gate 1: Radar geometry & dead-range mask (layover, water, S-SAR gaps) */
  g1: boolean;
  /** Gate 2: 2 km regional annulus rain detrend + robust beta(L,S) fit */
  g2: boolean;
  /** Gate 3: 2-cycle temporal persistence / drop->re-lock state machine */
  g3: boolean;
  /** Gate 4: OSM road / river / cropland land-use exclusion */
  g4: boolean;
  /** Gate 5: Connected-component area & morphology vote */
  g5: boolean;
}

export interface ThresholdsConfig {
  /** Minimum Z_struct (double-bounce CPR surge) sigma level */
  zStruct: number;
  /** Minimum Z_div (detrended L-vs-beta*S divergence) sigma level */
  zDiv: number;
  /** Minimum connected-component area in m^2 */
  minAreaM2: number;
}

export interface StressConfig {
  /** Inject +2.9 dB monsoon rain cell on current cycle */
  monsoonRain: boolean;
  /** Inject ISRO S-SAR SweepSAR transmit dead-range stripe */
  deadStripe: boolean;
}

export interface EngineParams {
  gates: GatesConfig;
  thresholds: ThresholdsConfig;
  stress: StressConfig;
}

export const DEFAULT_GATES: GatesConfig = { g1: true, g2: true, g3: true, g4: true, g5: true };
export const DEFAULT_THRESHOLDS: ThresholdsConfig = { zStruct: 2.8, zDiv: 2.3, minAreaM2: 600 };
export const DEFAULT_STRESS: StressConfig = { monsoonRain: false, deadStripe: false };

/* ------------------------------------------------------------------ */
/* Alert classification                                                 */
/* ------------------------------------------------------------------ */

export type AlertClass =
  | 'SUB_CANOPY_STRUCTURE'
  | 'CANOPY_CLEARING_PAD'
  | 'LINEAR_CORRIDOR_CUT';

export type PhaseState = 'HARDENED_RELOCK' | 'ACTIVE_EARTHWORK' | 'PERSISTENT_ANOMALY';

export interface AlertMetrics {
  meanZStruct: number;
  meanZDiv: number;
  meanCoh: number;
  meanDLhh: number;
  meanDSvol: number;
}

export interface AlertProfilePoint {
  lhh: number;
  svol: number;
  coh: number;
}

export interface Alert {
  id: string;
  alertClass: AlertClass;
  phaseState: PhaseState;
  confidence: number;
  areaM2: number;
  pixelCount: number;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  centroid: { px: number; py: number; lat: number; lon: number };
  metrics: AlertMetrics;
  profile: AlertProfilePoint[];
  pixels: number[];
}

/* ------------------------------------------------------------------ */
/* Procedural scenario definition                                       */
/* ------------------------------------------------------------------ */

export interface RectDef {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface CircleDef {
  cx: number;
  cy: number;
  /** Squared radius in pixels */
  r2: number;
}

/** Steep layover scarp that trips Gate 1 (slope > 30 deg) */
export interface RidgeDef {
  x: number;
  y: number;
  /** Weighted distance coefficients */
  wa: number;
  wb: number;
  radius: number;
  /** Hard gate bounds on the scarp extent */
  gateX: number;
  gateY: number;
  /** Max added slope in degrees */
  boost: number;
}

export interface RiverDef {
  baseY: number;
  sinAmp: number;
  sinFreq: number;
  cosAmp: number;
  cosFreq: number;
  /** Half-width in pixels */
  width: number;
}

export interface RoadDef {
  baseY: number;
  slope: number;
  sinAmp: number;
  sinFreq: number;
  /** Half-width in pixels */
  width: number;
}

export interface CroplandDef {
  rect: RectDef;
  /** S-band total-power drop at harvest (applied from cycle 2 onward) */
  harvestDb: number;
}

export interface SubCanopyTargetDef {
  rect: RectDef;
}

export interface ClearingPadTargetDef {
  circle: CircleDef;
}

export interface LinearCutTargetDef {
  x0: number;
  x1: number;
  baseY: number;
  slope: number;
  sinAmp: number;
  sinFreq: number;
  halfWidth: number;
  /** Corridor tip x at cycle 1 */
  progressT1: number;
  /** Corridor tip x at cycles >= 2 */
  progressT2Plus: number;
  /** Coherence re-locks west of this x at cycle 3 */
  relockX: number;
}

export interface TransientTrapDef {
  rect: RectDef;
  /** Cycle on which the 1-cycle wind/moisture burst appears */
  activeCycle: number;
}

export interface RoadActivityTrapDef {
  x0: number;
  x1: number;
  /** Half-width around the OSM road centerline */
  halfWidth: number;
  /** First cycle with maintenance activity */
  activeFromCycle: number;
}

export interface ScenarioConfig {
  slug: string;
  name: string;
  description: string;
  aoiName: string;
  track: string;
  frame: string;
  originLat: number;
  originLon: number;
  /** Per-cycle PRNG seed base (seed = base + cycle * 777) */
  seedBase: number;
  terrainSeeds: { demLow: number; demMid: number; canopy: number; cloud: number; cloudDetail: number };
  ridge: RidgeDef;
  river: RiverDef;
  cropland: CroplandDef;
  road: RoadDef;
  targets: {
    subCanopy: SubCanopyTargetDef;
    clearingPad: ClearingPadTargetDef;
    linearCut: LinearCutTargetDef;
    transientTrap: TransientTrapDef;
    roadActivity: RoadActivityTrapDef;
  };
}

/* ------------------------------------------------------------------ */
/* Synthesized scene (per-pixel arrays across T0..T3)                   */
/* ------------------------------------------------------------------ */

export interface CycleGrids {
  /** L-band HH linear power gamma0 */
  L_HH: Float32Array;
  /** L-band HV linear power gamma0 */
  L_HV: Float32Array;
  /** S-band Stokes g0 = RHRH + RVRV (compact-pol total power) */
  S_TOT: Float32Array;
  /** S-band Raney m-chi upper-canopy volume power P_v = g0 * (1 - m) */
  S_VOL: Float32Array;
  /** 20 m GUNW wrappedInterferogram coherence magnitude */
  COH: Float32Array;
}

export interface Scene {
  config: ScenarioConfig;
  degPerMLat: number;
  degPerMLon: number;
  slopeDeg: Float32Array;
  isLayover: Uint8Array;
  isWater: Uint8Array;
  isOsmRoad: Uint8Array;
  isCropland: Uint8Array;
  cloudMask: Float32Array;
  cyclesData: CycleGrids[];
}

/* ------------------------------------------------------------------ */
/* Engine evaluation results                                            */
/* ------------------------------------------------------------------ */

export interface PairEvalResult {
  valid: Uint8Array;
  deadGapMask: Uint8Array;
  rawLhh: Float32Array;
  rawLhv: Float32Array;
  rawSvol: Float32Array;
  rawCoh: Float32Array;
  dDiv: Float32Array;
  zStruct: Float32Array;
  zDiv: Float32Array;
  zCoh: Float32Array;
  detLhh: Float32Array;
  detLhv: Float32Array;
  detSvol: Float32Array;
  beta: number;
  /** Pixel classes before Gate 3/5: 0 none, 1 sub-canopy, 2 clearing */
  cls: Uint8Array;
}

export interface EngineResult extends PairEvalResult {
  finalCls: Uint8Array;
  alerts: Alert[];
  cueEfficiency: number;
  rejectedPx: number;
  rawTriggerPx: number;
  gate3KilledPx: number;
  gate5KilledPx: number;
  elapsedMs: number;
}

/** Serializable summary of a run (for persistence + API transport) */
export interface RunSummary {
  scenarioSlug: string;
  cycle: number;
  gates: GatesConfig;
  thresholds: ThresholdsConfig;
  stress: StressConfig;
  beta: number;
  cueEfficiency: number;
  alertCount: number;
  elapsedMs: number;
  rejectedPx: number;
}
