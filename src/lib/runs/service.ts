/**
 * Run service — the authoritative server-side engine executor.
 *
 * Every persisted run and every export artifact flows through this module
 * so that the database contents and the AI Agent Handoff Pack are always
 * generated from one canonical evaluation path:
 *
 *   parseScoreRequest -> executeRun -> (optional) persistRun -> toSummaryDTO
 *
 * Scene objects are memoized per scenario slug (buildScene is deterministic
 * and pure; the memo avoids re-synthesizing identical grids per request).
 */

import prisma from '@/lib/db';
import {
  buildScene,
  getScenario,
  runDetectionEngine,
  scenarioList,
  type EngineParams,
  type EngineResult,
  type Scene,
} from '@/lib/physics';
import { buildGeoJSON, buildMasterAgentSpec, buildPipelineConfig } from '@/lib/export';
import { BadRequestError, alertToDTO, type RunDetailDTO, type RunSummaryDTO } from './transport';
import { CYCLES, type Alert, type AlertClass, type AlertProfilePoint, type PhaseState } from '@/lib/physics/types';

/* ------------------------------------------------------------------ */
/* Scene cache (deterministic scenes)                                  */
/* ------------------------------------------------------------------ */

const sceneCache = new Map<string, Scene>();

export function getScene(slug: string): Scene {
  let scene = sceneCache.get(slug);
  if (!scene) {
    scene = buildScene(getScenario(slug));
    sceneCache.set(slug, scene);
  }
  return scene;
}

/* ------------------------------------------------------------------ */
/* Execution                                                           */
/* ------------------------------------------------------------------ */

export interface ExecutedRun {
  scenarioSlug: string;
  scenarioName: string;
  cycle: number;
  params: EngineParams;
  result: EngineResult;
}

export function executeRun(scenarioSlug: string, cycle: number, params: EngineParams): ExecutedRun {
  const scene = getScene(scenarioSlug); // throws on unknown slug
  const result = runDetectionEngine(scene, cycle, params);
  return {
    scenarioSlug,
    scenarioName: scene.config.name,
    cycle,
    params,
    result,
  };
}

export function toSummaryDTO(run: ExecutedRun): RunSummaryDTO {
  const r = run.result;
  return {
    scenarioSlug: run.scenarioSlug,
    scenarioName: run.scenarioName,
    cycle: run.cycle,
    gates: run.params.gates,
    thresholds: run.params.thresholds,
    stress: run.params.stress,
    beta: r.beta,
    cueEfficiency: r.cueEfficiency,
    alertCount: r.alerts.length,
    elapsedMs: r.elapsedMs,
    rejectedPx: r.rejectedPx,
  };
}

export function toDetailDTO(run: ExecutedRun, extra?: Partial<RunDetailDTO>): RunDetailDTO {
  return {
    ...toSummaryDTO(run),
    alerts: run.result.alerts.map(alertToDTO),
    ...extra,
  };
}

/* ------------------------------------------------------------------ */
/* Handoff pack builders (single source for live + saved runs)          */
/* ------------------------------------------------------------------ */

export function buildRunGeoJson(run: ExecutedRun) {
  return buildGeoJSON(run.result.alerts, getScenario(run.scenarioSlug), {
    cycle: run.cycle,
    beta: run.result.beta,
    cueEfficiency: run.result.cueEfficiency,
  });
}

export function buildRunAgentSpec(run: ExecutedRun) {
  return buildMasterAgentSpec(run.params, getScenario(run.scenarioSlug), {
    activeCycleDate: CYCLES[run.cycle]?.date,
  });
}

export function buildRunPipelineConfig(run: ExecutedRun) {
  return buildPipelineConfig(run.params);
}

/* ------------------------------------------------------------------ */
/* Persistence                                                          */
/* ------------------------------------------------------------------ */

export async function persistRun(run: ExecutedRun, notes?: string): Promise<string> {
  const scenario = await prisma.scenario.findUnique({ where: { slug: run.scenarioSlug } });
  if (!scenario) throw new BadRequestError(`Scenario not in registry: ${run.scenarioSlug}`);

  const geojson = JSON.stringify(buildRunGeoJson(run));

  // Transactional: the run row and its queryable alert rows commit or roll
  // back together, so alertCount can never disagree with the alert table.
  const saved = await prisma.$transaction(async (tx) => {
    const row = await tx.detectionRun.create({
      data: {
        scenarioId: scenario.id,
        cycle: run.cycle,
        gates: JSON.stringify(run.params.gates),
        thresholds: JSON.stringify(run.params.thresholds),
        stress: JSON.stringify(run.params.stress),
        layer: null,
        beta: run.result.beta,
        cueEfficiency: run.result.cueEfficiency,
        alertCount: run.result.alerts.length,
        elapsedMs: run.result.elapsedMs,
        rejectedPx: run.result.rejectedPx,
        geojson,
        alertsJson: JSON.stringify(run.result.alerts.map(alertToDTO)),
        notes: notes ?? null,
      },
    });

    // Persist individual alert records (queryable cue list).
    if (run.result.alerts.length > 0) {
      await tx.alertRecord.createMany({
        data: run.result.alerts.map((a: Alert) => ({
          runId: row.id,
          cueId: a.id,
          alertClass: a.alertClass,
          phaseState: a.phaseState,
          confidence: a.confidence,
          areaM2: a.areaM2,
          centroidLat: a.centroid.lat,
          centroidLon: a.centroid.lon,
          meanZStruct: a.metrics.meanZStruct,
          meanZDiv: a.metrics.meanZDiv,
          meanCoh: a.metrics.meanCoh,
          deltaLhhDb: a.metrics.meanDLhh,
          deltaSvolDb: a.metrics.meanDSvol,
        })),
      });
    }

    return row;
  });

  return saved.id;
}

/* ------------------------------------------------------------------ */
/* Saved run queries                                                    */
/* ------------------------------------------------------------------ */

const isAlertClass = (v: string): v is AlertClass =>
  v === 'SUB_CANOPY_STRUCTURE' || v === 'CANOPY_CLEARING_PAD' || v === 'LINEAR_CORRIDOR_CUT';

const isPhaseState = (v: string): v is PhaseState =>
  v === 'HARDENED_RELOCK' || v === 'ACTIVE_EARTHWORK' || v === 'PERSISTENT_ANOMALY';

function savedToDetailDTO(
  run: {
    id: string;
    cycle: number;
    gates: string;
    thresholds: string;
    stress: string;
    beta: number;
    cueEfficiency: number;
    alertCount: number;
    elapsedMs: number;
    rejectedPx: number;
    notes: string | null;
    createdAt: Date;
    scenario: { slug: string; name: string };
    alerts: Array<{
      cueId: string;
      alertClass: string;
      phaseState: string;
      confidence: number;
      areaM2: number;
      centroidLat: number;
      centroidLon: number;
      meanZStruct: number;
      meanZDiv: number;
      meanCoh: number;
      deltaLhhDb: number;
      deltaSvolDb: number;
    }>;
  }
): RunDetailDTO {
  const alerts = run.alerts.map((a) => ({
    id: a.cueId,
    alertClass: (isAlertClass(a.alertClass) ? a.alertClass : 'SUB_CANOPY_STRUCTURE') as AlertClass,
    phaseState: (isPhaseState(a.phaseState) ? a.phaseState : 'PERSISTENT_ANOMALY') as PhaseState,
    confidence: a.confidence,
    areaM2: a.areaM2,
    pixelCount: 0,
    bbox: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
    centroid: { px: 0, py: 0, lat: a.centroidLat, lon: a.centroidLon },
    metrics: {
      meanZStruct: a.meanZStruct,
      meanZDiv: a.meanZDiv,
      meanCoh: a.meanCoh,
      meanDLhh: a.deltaLhhDb,
      meanDSvol: a.deltaSvolDb,
    },
    profile: [] as AlertProfilePoint[],
    pixels: [] as number[],
  }));

  return {
    scenarioSlug: run.scenario.slug,
    scenarioName: run.scenario.name,
    cycle: run.cycle,
    gates: JSON.parse(run.gates),
    thresholds: JSON.parse(run.thresholds),
    stress: JSON.parse(run.stress),
    beta: run.beta,
    cueEfficiency: run.cueEfficiency,
    alertCount: run.alertCount,
    elapsedMs: run.elapsedMs,
    rejectedPx: run.rejectedPx,
    alerts,
    notes: run.notes ?? undefined,
    savedRunId: run.id,
    createdAt: run.createdAt.toISOString(),
  };
}

export type RunSortField = 'createdAt' | 'beta' | 'alertCount' | 'cueEfficiency';

export interface ListRunsOptions {
  scenarioSlug?: string;
  cycle?: number;
  sort?: RunSortField;
  order?: 'asc' | 'desc';
  from?: Date;
  to?: Date;
  limit?: number;
}

/**
 * List saved runs with optional filtering (scenario, cycle, date range),
 * sorting, and a size cap. Newest first unless an explicit sort is given.
 */
export async function listRuns(options: ListRunsOptions | string = {}): Promise<RunDetailDTO[]> {
  // Backward-compatible string form: listRuns('sahyadri-hydro-pad')
  const opts: ListRunsOptions =
    typeof options === 'string' ? { scenarioSlug: options } : options;

  const where = {
    ...(opts.scenarioSlug ? { scenario: { slug: opts.scenarioSlug } } : {}),
    ...(opts.cycle !== undefined ? { cycle: opts.cycle } : {}),
    ...(opts.from || opts.to
      ? { createdAt: { ...(opts.from ? { gte: opts.from } : {}), ...(opts.to ? { lte: opts.to } : {}) } }
      : {}),
  };

  const sortField: RunSortField = opts.sort ?? 'createdAt';
  const runs = await prisma.detectionRun.findMany({
    where,
    orderBy: { [sortField]: opts.order ?? 'desc' },
    take: Math.min(Math.max(opts.limit ?? 50, 1), 200),
    include: {
      scenario: { select: { slug: true, name: true } },
      alerts: {
        orderBy: { cueId: 'asc' },
        select: {
          cueId: true,
          alertClass: true,
          phaseState: true,
          confidence: true,
          areaM2: true,
          centroidLat: true,
          centroidLon: true,
          meanZStruct: true,
          meanZDiv: true,
          meanCoh: true,
          deltaLhhDb: true,
          deltaSvolDb: true,
        },
      },
    },
  });
  return runs.map(savedToDetailDTO);
}

/** Fetch one saved run by id. Returns null when not found. */
export async function getSavedRun(id: string): Promise<RunDetailDTO | null> {
  const run = await prisma.detectionRun.findUnique({
    where: { id },
    include: {
      scenario: { select: { slug: true, name: true } },
      alerts: {
        orderBy: { cueId: 'asc' },
        select: {
          cueId: true,
          alertClass: true,
          phaseState: true,
          confidence: true,
          areaM2: true,
          centroidLat: true,
          centroidLon: true,
          meanZStruct: true,
          meanZDiv: true,
          meanCoh: true,
          deltaLhhDb: true,
          deltaSvolDb: true,
        },
      },
    },
  });
  return run ? savedToDetailDTO(run) : null;
}

export interface ReplayVerification {
  run: RunDetailDTO;
  /** True when every deterministic summary field matches the persisted record. */
  verified: boolean;
  /** Names of fields that diverged (empty when verified). */
  mismatches: string[];
}

/**
 * Re-execute a saved run's exact configuration (reproducibility check) and
 * verify the fresh summary against the persisted record field-by-field —
 * beta, cueEfficiency, alertCount, rejectedPx, and every alert's
 * class/id/confidence/area. `elapsedMs` is wall-clock and intentionally
 * excluded. Fails closed: any divergence is reported, never masked.
 */
export async function replaySavedRun(id: string): Promise<ReplayVerification | null> {
  const saved = await getSavedRun(id);
  if (!saved) return null;
  const run = executeRun(saved.scenarioSlug, saved.cycle, {
    gates: saved.gates,
    thresholds: saved.thresholds,
    stress: saved.stress,
  });
  const fresh = toDetailDTO(run, { savedRunId: id, notes: saved.notes, createdAt: saved.createdAt });

  const mismatches: string[] = [];
  if (fresh.beta !== saved.beta) mismatches.push('beta');
  if (fresh.cueEfficiency !== saved.cueEfficiency) mismatches.push('cueEfficiency');
  if (fresh.alertCount !== saved.alertCount) mismatches.push('alertCount');
  if (fresh.rejectedPx !== saved.rejectedPx) mismatches.push('rejectedPx');
  if (fresh.alerts.length !== saved.alerts.length) {
    mismatches.push('alerts.length');
  } else {
    fresh.alerts.forEach((a, i) => {
      const s = saved.alerts[i];
      if (
        s &&
        (a.id !== s.id || a.alertClass !== s.alertClass || a.confidence !== s.confidence ||
          a.areaM2 !== s.areaM2 || a.phaseState !== s.phaseState)
      ) {
        mismatches.push(`alerts[${i}]`);
      }
    });
  }

  return { run: fresh, verified: mismatches.length === 0, mismatches };
}

/**
 * Re-execute a saved run once and build all three handoff artifacts from the
 * genuine kernel output (real alert objects, not the persisted summary), so a
 * downloaded GeoJSON always contains the run's full feature set.
 * Single DB fetch; returns null when the run does not exist.
 */
export async function buildSavedRunArtifacts(
  id: string
): Promise<{ spec: string; geojson: object; config: object } | null> {
  const saved = await getSavedRun(id);
  if (!saved) return null;
  const run = executeRun(saved.scenarioSlug, saved.cycle, {
    gates: saved.gates,
    thresholds: saved.thresholds,
    stress: saved.stress,
  });
  return {
    spec: buildRunAgentSpec(run),
    geojson: buildRunGeoJson(run),
    config: buildRunPipelineConfig(run),
  };
}

/** Delete a saved run. Returns whether a row was removed. */
export async function deleteSavedRun(id: string): Promise<boolean> {
  const res = await prisma.detectionRun.deleteMany({ where: { id } });
  return res.count > 0;
}

/** Scenario registry listing (DB rows joined with kernel metadata). */
export async function listScenarios() {
  return scenarioList();
}

/* ------------------------------------------------------------------ */
/* Gate presets                                                         */
/* ------------------------------------------------------------------ */

export interface PresetDTO {
  id: string;
  name: string;
  notes?: string;
  gates: EngineParams['gates'];
  thresholds: EngineParams['thresholds'];
  createdAt?: string;
  updatedAt?: string;
}

export async function listPresets(): Promise<PresetDTO[]> {
  const rows = await prisma.gatePreset.findMany({ orderBy: { name: 'asc' } });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    notes: r.notes ?? undefined,
    gates: JSON.parse(r.gates),
    thresholds: JSON.parse(r.thresholds),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function createPreset(input: {
  name: string;
  notes?: string;
  gates: EngineParams['gates'];
  thresholds: EngineParams['thresholds'];
}): Promise<PresetDTO> {
  if (!input.name || input.name.trim().length < 2 || input.name.trim().length > 60) {
    throw new BadRequestError('Preset name must be 2-60 characters.');
  }
  const row = await prisma.gatePreset.upsert({
    where: { name: input.name.trim() },
    update: {
      notes: input.notes?.slice(0, 1000) ?? null,
      gates: JSON.stringify(input.gates),
      thresholds: JSON.stringify(input.thresholds),
    },
    create: {
      name: input.name.trim(),
      notes: input.notes?.slice(0, 1000) ?? null,
      gates: JSON.stringify(input.gates),
      thresholds: JSON.stringify(input.thresholds),
    },
  });
  return {
    id: row.id,
    name: row.name,
    notes: row.notes ?? undefined,
    gates: JSON.parse(row.gates),
    thresholds: JSON.parse(row.thresholds),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function deletePreset(id: string): Promise<boolean> {
  const res = await prisma.gatePreset.deleteMany({ where: { id } });
  return res.count > 0;
}
