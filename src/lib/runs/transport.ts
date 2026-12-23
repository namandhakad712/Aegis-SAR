/**
 * JSON transport contracts shared by the API routes, the run service,
 * and the browser workstation.
 *
 * The physics kernel is pure and isomorphic: the browser runs it locally
 * for zero-latency interactivity, the server runs the identical module
 * as the authoritative executor for persisted runs and exports.
 */

import type {
  Alert,
  AlertClass,
  AlertMetrics,
  AlertProfilePoint,
  EngineParams,
  GatesConfig,
  PhaseState,
  StressConfig,
  ThresholdsConfig,
} from '@/lib/physics/types';

export type { GatesConfig, ThresholdsConfig, StressConfig, EngineParams };

/* ------------------------------------------------------------------ */
/* DTOs (fully JSON-serializable)                                       */
/* ------------------------------------------------------------------ */

export interface AlertDTO {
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
  /** Flat pixel indices (grid-major) — used by the canvas overlay. */
  pixels: number[];
}

export interface RunSummaryDTO {
  scenarioSlug: string;
  scenarioName: string;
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

export interface RunDetailDTO extends RunSummaryDTO {
  alerts: AlertDTO[];
  notes?: string;
  savedRunId?: string;
  createdAt?: string;
}

export function alertToDTO(a: Alert): AlertDTO {
  return {
    id: a.id,
    alertClass: a.alertClass,
    phaseState: a.phaseState,
    confidence: a.confidence,
    areaM2: a.areaM2,
    pixelCount: a.pixelCount,
    bbox: a.bbox,
    centroid: a.centroid,
    metrics: a.metrics,
    profile: a.profile,
    pixels: a.pixels,
  };
}

/* ------------------------------------------------------------------ */
/* Request payload parsing & validation (dependency-free)              */
/* ------------------------------------------------------------------ */

export class BadRequestError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = 'BadRequestError';
  }
}

function asBool(v: unknown, fallback: boolean, field: string): boolean {
  if (v === undefined || v === null) return fallback;
  if (typeof v === 'boolean') return v;
  if (v === 'true') return true;
  if (v === 'false') return false;
  throw new BadRequestError(`Field "${field}" must be a boolean.`);
}

function asNumber(v: unknown, fallback: number, min: number, max: number, field: string): number {
  if (v === undefined || v === null) return fallback;
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) throw new BadRequestError(`Field "${field}" must be a finite number.`);
  if (n < min || n > max) {
    throw new BadRequestError(`Field "${field}" out of range [${min}, ${max}]: ${n}`);
  }
  return n;
}

/** Integer-valued variant of asNumber (fractional indices would index arrays as undefined). */
function asInt(v: unknown, fallback: number, min: number, max: number, field: string): number {
  const n = asNumber(v, fallback, min, max, field);
  if (!Number.isInteger(n)) {
    throw new BadRequestError(`Field "${field}" must be an integer.`);
  }
  return n;
}

export interface ScoreRequest {
  scenarioSlug: string;
  cycle: number;
  params: EngineParams;
  notes?: string;
  save?: boolean;
}

/**
 * Parses and validates a JSON request body into a fully-typed
 * ScoreRequest. Unknown fields are ignored; missing fields fall back to
 * engine defaults; all numbers are clamped to physically sane ranges.
 */
export function parseScoreRequest(body: unknown): ScoreRequest {
  if (typeof body !== 'object' || body === null) {
    throw new BadRequestError('Request body must be a JSON object.');
  }
  const b = body as Record<string, unknown>;

  const scenarioSlugRaw: unknown =
    typeof b.scenarioSlug === 'string' ? b.scenarioSlug : b.scenario_slug;
  if (typeof scenarioSlugRaw !== 'string' || scenarioSlugRaw.length === 0) {
    throw new BadRequestError('Field "scenarioSlug" is required.');
  }
  const scenarioSlug: string = scenarioSlugRaw;

  const cycle = asInt(b.cycle, 3, 0, 3, 'cycle');

  const g = (b.gates ?? {}) as Record<string, unknown>;
  const t = (b.thresholds ?? {}) as Record<string, unknown>;
  const s = (b.stress ?? {}) as Record<string, unknown>;

  const params: EngineParams = {
    gates: {
      g1: asBool(g.g1, true, 'gates.g1'),
      g2: asBool(g.g2, true, 'gates.g2'),
      g3: asBool(g.g3, true, 'gates.g3'),
      g4: asBool(g.g4, true, 'gates.g4'),
      g5: asBool(g.g5, true, 'gates.g5'),
    },
    thresholds: {
      zStruct: asNumber(t.zStruct, 2.8, 1.0, 6.0, 'thresholds.zStruct'),
      zDiv: asNumber(t.zDiv, 2.3, 1.0, 6.0, 'thresholds.zDiv'),
      minAreaM2: asNumber(t.minAreaM2, 600, 100, 20000, 'thresholds.minAreaM2'),
    },
    stress: {
      monsoonRain: asBool(s.monsoonRain, false, 'stress.monsoonRain'),
      deadStripe: asBool(s.deadStripe, false, 'stress.deadStripe'),
    },
  };

  return {
    scenarioSlug,
    cycle,
    params,
    notes: typeof b.notes === 'string' ? b.notes.slice(0, 2000) : undefined,
    save: asBool(b.save, false, 'save'),
  };
}