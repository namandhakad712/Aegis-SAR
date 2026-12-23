/**
 * Export generator suite — GeoJSON (RFC-7946), pipeline_config.json,
 * AGENT_SPEC.md handoff pack.
 *
 * These builders turn live engine output into downstream-agent contracts:
 * the GeoJSON must be a WGS84 FeatureCollection whose polygons close, the
 * pipeline config is a machine-executable data contract (CRIDs are the
 * ground truth for ASF / Bhoonidhi ingestion), and the agent spec is the
 * prompt that rebuilds this engine elsewhere.
 */
import { describe, expect, it } from 'vitest';

import { buildGeoJSON } from '@/lib/export';
import { buildPipelineConfig, ENGINE_VERSION } from '@/lib/export';
import { buildMasterAgentSpec } from '@/lib/export';
import {
  DEFAULT_GATES,
  DEFAULT_STRESS,
  DEFAULT_THRESHOLDS,
  buildScene,
  getScenario,
  runDetectionEngine,
  type EngineParams,
} from '@/lib/physics';

const cfg = getScenario('ne-corridor-benchmark');
const scene = buildScene(cfg);
const defaultParams: EngineParams = {
  gates: { ...DEFAULT_GATES },
  thresholds: { ...DEFAULT_THRESHOLDS },
  stress: { ...DEFAULT_STRESS },
};
const run = runDetectionEngine(scene, 3, defaultParams);
// Verified smoke anchors (ne-corridor, cycle 3, defaults):
const FIXED_NOW = new Date('2026-12-22T00:00:00.000Z');

/* ------------------------------------------------------------------ */
/* buildGeoJSON                                                         */
/* ------------------------------------------------------------------ */

describe('buildGeoJSON', () => {
  const gj = buildGeoJSON(run.alerts, cfg, {
    cycle: 3,
    beta: run.beta,
    cueEfficiency: run.cueEfficiency,
    generatedAt: FIXED_NOW,
  });

  it('is an RFC-7946 FeatureCollection with one feature per alert', () => {
    expect(gj.type).toBe('FeatureCollection');
    expect(gj.features).toHaveLength(run.alerts.length); // 5 for ne-corridor
  });

  it('renders each alert as a closed 5-position Polygon ring', () => {
    for (const f of gj.features) {
      expect(f.type).toBe('Feature');
      expect(f.geometry.type).toBe('Polygon');
      const ring = f.geometry.coordinates[0];
      expect(ring).toHaveLength(5); // 4 corners + closing repeat
      // RFC-7946 §3.1.6: first and last positions must be identical.
      expect(ring[4][0]).toBe(ring[0][0]);
      expect(ring[4][1]).toBe(ring[0][1]);
    }
  });

  it('places coordinates in [lon, lat] order inside the NE-Corridor AOI', () => {
    // originLon 93.798, originLat 27.424; grid spans +3.2 km E / -2.4 km S.
    for (const f of gj.features) {
      for (const [lon, lat] of f.geometry.coordinates[0]) {
        expect(lon).toBeGreaterThan(93.798);
        expect(lon).toBeLessThan(95);
        expect(lat).toBeLessThan(27.424 + 1e-9);
        expect(lat).toBeGreaterThan(27.2); // ~27.4 at grid top
      }
    }
    // First feature is the sub-canopy compound (bbox x 58..64, y 34..39):
    // minLon = 93.798 + 58*20m in degrees ≈ 93.8097,
    // minLat = 27.424 - 39*20m in degrees ≈ 27.4170.
    const f0 = gj.features[0];
    const [minLon, minLat] = f0.geometry.coordinates[0][0];
    expect(minLon).toBeGreaterThan(93.80);
    expect(minLon).toBeLessThan(93.82);
    expect(minLat).toBeGreaterThan(27.415);
    expect(minLat).toBeLessThan(27.424);
    // Bounding ring must close around the full cluster extent: max corner
    // differs from min corner in BOTH lon and lat.
    const [maxLon, maxLat] = f0.geometry.coordinates[0][2];
    expect(maxLon).toBeGreaterThan(minLon);
    expect(maxLat).toBeGreaterThan(minLat);
    // The bbox spans the 7-px compound width (~141 m in lon degrees).
    expect(maxLon - minLon).toBeCloseTo(7 * 20 * (1 / (111320 * Math.cos((27.424 * Math.PI) / 180))), 4);
  });

  it('carries the full metadata contract (joint-observation + fitted beta)', () => {
    expect(gj.metadata.joint_observation_only).toBe(true);
    expect(typeof gj.metadata.fitted_beta_slope).toBe('number');
    expect(gj.metadata.fitted_beta_slope).toBeCloseTo(0.45, 2);
    expect(gj.metadata.cue_efficiency_pct).toBe(run.cueEfficiency);
    expect(gj.metadata.scenario).toBe('ne-corridor-benchmark');
    expect(gj.metadata.aoi).toBe('NE-CORRIDOR-BENCHMARK');
    expect(gj.metadata.generated_utc).toBe(FIXED_NOW.toISOString());
    // Reference cycle is always T0 (2026-11-06); active cycle echoes input.
    expect(gj.metadata.reference_cycle).toBe('2026-11-06');
    expect(gj.metadata.active_cycle).toBe('2026-12-12');
    // CRIDs naming the exact ingestion sources.
    expect(gj.metadata.l_band_source).toContain('P05036');
    expect(gj.metadata.s_band_source).toContain('P00500');
  });

  it('projects every alert into cue/phase/classification properties', () => {
    for (let i = 0; i < gj.features.length; i++) {
      const p = gj.features[i].properties;
      const a = run.alerts[i];
      expect(p.cue_id).toBe(a.id);
      expect(p.classification).toBe(a.alertClass);
      expect(p.confidence_pct).toBe(a.confidence);
      expect(p.phase_state).toBe(a.phaseState);
      expect(p.area_m2).toBe(Math.round(a.areaM2));
      expect(p.recommended_cue_sensor).toContain('SAR');
    }
  });

  it('emits zero features (still valid RFC-7946) for an empty alert queue', () => {
    const empty = buildGeoJSON([], cfg, {
      cycle: 0,
      beta: 0.85,
      cueEfficiency: 100,
      generatedAt: FIXED_NOW,
    });
    expect(empty.type).toBe('FeatureCollection');
    expect(empty.features).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* buildPipelineConfig                                                   */
/* ------------------------------------------------------------------ */

describe('buildPipelineConfig', () => {
  const pc = buildPipelineConfig(defaultParams);

  it('pins engine version 3.0.0', () => {
    expect(ENGINE_VERSION).toBe('3.0.0');
    expect(pc.version).toBe('3.0.0');
    expect(pc.engine).toBe('AEGIS-SAR Dual-Band L+S FOPEN Tip-and-Cue');
  });

  it('encodes the ASF L-band data contract (CRID P05036)', () => {
    const asf = pc.data_contract.asf_l_band;
    expect(asf.required_crid).toBe('P05036');
    expect(asf.products).toContain('NISAR_L2_PR_GCOV');
    expect(asf.products).toContain('NISAR_L2_PR_GUNW');
    expect(asf.joint_observation_filter).toBe(true);
    // 20 m wrapped-interferogram coherence is the exact GUNW path.
    expect(asf.gunw_coherence_20m_path).toBe(
      '/science/LSAR/GUNW/grids/frequencyA/wrappedInterferogram/HH/coherenceMagnitude'
    );
    expect(asf.gcov_paths).toContain('/science/LSAR/GCOV/grids/frequencyA/HHHH');
    expect(asf.gcov_paths).toContain('/science/LSAR/GCOV/grids/frequencyA/HVHV');
  });

  it('encodes the Bhoonidhi S-band data contract (CRID P00500)', () => {
    const b = pc.data_contract.bhoonidhi_s_band;
    expect(b.required_crid).toBe('P00500');
    expect(b.product).toBe('L2_S_GCOV');
    expect(b.baseline).toBe('v1.4.0');
    expect(b.compact_pol_decomposition).toBe('Raney_Stokes_m_chi');
    expect(b.supported_modes).toContain('COMPACT_CR');
  });

  it('locks the common grid to 20 m posting and strict orbit stacking', () => {
    expect(pc.common_grid.posting_m).toBe(20);
    expect(pc.common_grid.orbit_lock).toBe('STRICT_SAME_TRACK_FRAME_DIRECTION');
  });

  it('carries all 5 confounder gates with enabled flags mirroring input gates', () => {
    const g = pc.confounder_gates;
    const keys = Object.keys(g);
    expect(keys).toHaveLength(5);
    expect(keys).toContain('gate_1_geometry_and_dead_range');
    expect(keys).toContain('gate_2_annulus_rain_detrend');
    expect(keys).toContain('gate_3_temporal_persistence');
    expect(keys).toContain('gate_4_osm_and_cropland_mask');
    expect(keys).toContain('gate_5_morphology_and_area');
    // All-on default: every gate enabled.
    for (const k of keys) {
      expect(g[k as keyof typeof g].enabled, `${k} enabled`).toBe(true);
    }
    // Gate flags mirror a custom input, e.g. g3/g5 disabled.
    const custom = buildPipelineConfig({
      ...defaultParams,
      gates: { ...DEFAULT_GATES, g3: false, g5: false },
    });
    expect(custom.confounder_gates.gate_3_temporal_persistence.enabled).toBe(false);
    expect(custom.confounder_gates.gate_5_morphology_and_area.enabled).toBe(false);
    expect(custom.confounder_gates.gate_1_geometry_and_dead_range.enabled).toBe(true);
    // Gate 5 min area echoes the threshold (and updates when tuned).
    expect(g.gate_5_morphology_and_area.min_area_m2).toBe(600);
    const tuned = buildPipelineConfig({
      ...defaultParams,
      thresholds: { zStruct: 3.2, zDiv: 2.3, minAreaM2: 1200 },
    });
    expect(tuned.confounder_gates.gate_5_morphology_and_area.min_area_m2).toBe(1200);
    expect(tuned.detection_thresholds.z_struct_min).toBe(3.2);
  });

  it('propagates the detection thresholds into the machine contract', () => {
    expect(pc.detection_thresholds.z_struct_min).toBe(2.8);
    expect(pc.detection_thresholds.z_div_min).toBe(2.3);
    expect(pc.detection_thresholds.clearing_delta_lhv_db_max).toBe(-1.9);
    expect(pc.detection_thresholds.relock_coherence_min).toBe(0.62);
  });
});

/* ------------------------------------------------------------------ */
/* buildMasterAgentSpec                                                  */
/* ------------------------------------------------------------------ */

describe('buildMasterAgentSpec', () => {
  const spec = buildMasterAgentSpec(defaultParams, cfg);
  const specTuned = buildMasterAgentSpec(
    { ...defaultParams, thresholds: { zStruct: 3.5, zDiv: 2.1, minAreaM2: 900 } },
    cfg,
    { activeCycleDate: '2026-11-18' }
  );

  it('is a titled AI-agent build prompt naming the engine version', () => {
    expect(spec).toContain('# AI AGENT PRODUCTION BUILD SPEC: AEGIS-SAR');
    expect(spec).toContain('AGENT'); // title carries the agent framing
    expect(spec).toContain('v3.0.0');
  });

  it('names both ingestion CRIDs and the exact product paths', () => {
    expect(spec).toContain('P05036');
    expect(spec).toContain('P00500');
    expect(spec).toContain('L2_GCOV');
    expect(spec).toContain('L2_GUNW');
    expect(spec).toContain('wrappedInterferogram/HH/coherenceMagnitude');
    expect(spec).toContain('Raney m-chi');
  });

  it('carries the AOI identity, track/frame, and active cycle', () => {
    expect(spec).toContain(cfg.aoiName); // NE-CORRIDOR-BENCHMARK
    expect(spec).toContain('Track 042');
    expect(spec).toContain('Frame 088');
    expect(spec).toContain('2026-12-12'); // default active cycle date (T3)
    expect(specTuned).toContain('2026-11-18'); // overridden active date (T1)
  });

  it('embeds the live zStruct threshold and propagates tuning', () => {
    // Default spec: z_struct_min = 2.8 rendered as the literal threshold.
    expect(spec).toContain('z_struct_min = 2.8');
    expect(spec).toContain('min_area_m2 = 600');
    expect(specTuned).toContain('z_struct_min = 3.5');
    expect(specTuned).toContain('z_div_min = 2.1');
    expect(specTuned).toContain('min_area_m2 = 900');
  });

  it('spells out all 5 confounder gates and the unit-test obligation', () => {
    expect(spec).toContain('Gate 1 (Geometry & Dead-Range)');
    expect(spec).toContain('Gate 2 (Weather Detrend)');
    expect(spec).toContain('Gate 3 (2-Cycle Persistence)');
    expect(spec).toContain('Gate 4 (OSM & Land-Use Mask)');
    expect(spec).toContain('Gate 5 (Morphology & Cross-Orbit Vote)');
    // Downstream agents MUST prove the adversarial invariants.
    expect(spec).toContain('test_adversarial');
    expect(spec).toContain('0 false alerts');
  });

  it('mentions all three alert classifications', () => {
    expect(spec).toContain('LINEAR_CORRIDOR_CUT');
    expect(spec).toContain('SUB_CANOPY_STRUCTURE');
    expect(spec).toContain('CANOPY_CLEARING_PAD');
  });
});

/* ------------------------------------------------------------------ */
/* Scenario parameterization of the GeoJSON AOI placement               */
/* ------------------------------------------------------------------ */

describe('buildGeoJSON across scenarios (AOI geo-anchoring)', () => {
  it('anchors every scenario around its own origin lon/lat', () => {
    const slugs: Array<[string, number, number]> = [
      ['ne-corridor-benchmark', 93.798, 27.424],
      ['sahyadri-hydro-pad', 75.214, 13.612],
      ['monsoon-delta-basin', 94.206, 26.902],
    ];
    for (const [slug, lon, lat] of slugs) {
      const c = getScenario(slug);
      const s = buildScene(c);
      const r = runDetectionEngine(s, 3, defaultParams);
      const out = buildGeoJSON(r.alerts, c, {
        cycle: 3,
        beta: r.beta,
        cueEfficiency: r.cueEfficiency,
        generatedAt: FIXED_NOW,
      });
      expect(out.features.length).toBe(r.alerts.length);
      expect(out.features.length).toBeGreaterThan(0);
      for (const f of out.features) {
        for (const [lo, la] of f.geometry.coordinates[0]) {
          // All polygons lie just east/south of the AOI origin, within the
          // 3.2 x 2.4 km grid footprint (degrees shrink with cos(lat)).
          expect(lo).toBeGreaterThan(lon);
          expect(lo).toBeLessThan(lon + 0.1);
          expect(la).toBeLessThan(lat);
          expect(la).toBeGreaterThan(lat - 0.05);
        }
      }
      expect(out.metadata.aoi).toBe(c.aoiName);
    }
  });
});
