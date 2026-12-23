/**
 * RFC-7946 GeoJSON Tip-and-Cue export.
 * Live polygons generated from the current alert queue, in WGS84 lon/lat.
 */

import type { Alert, EngineParams, ScenarioConfig } from '@/lib/physics/types';
import { CYCLES, PIXEL_M } from '@/lib/physics/types';

export interface GeoJSONExport {
  type: 'FeatureCollection';
  name: string;
  metadata: {
    generated_utc: string;
    reference_cycle: string;
    active_cycle: string;
    l_band_source: string;
    s_band_source: string;
    joint_observation_only: boolean;
    fitted_beta_slope: number;
    cue_efficiency_pct: number;
    scenario: string;
    aoi: string;
  };
  features: ReturnType<typeof alertToFeature>[];
}

interface AlertFeature {
  type: 'Feature';
  properties: Record<string, string | number>;
  geometry: {
    type: 'Polygon';
    coordinates: [number, number][][];
  };
}

function alertToFeature(
  a: Alert,
  cfg: ScenarioConfig,
  degPerMLat: number,
  degPerMLon: number
): AlertFeature {
  const minLon = cfg.originLon + a.bbox.minX * PIXEL_M * degPerMLon;
  const maxLon = cfg.originLon + (a.bbox.maxX + 1) * PIXEL_M * degPerMLon;
  const maxLat = cfg.originLat - a.bbox.minY * PIXEL_M * degPerMLat;
  const minLat = cfg.originLat - (a.bbox.maxY + 1) * PIXEL_M * degPerMLat;
  const r6 = (v: number) => Number(v.toFixed(6));

  return {
    type: 'Feature',
    properties: {
      cue_id: a.id,
      classification: a.alertClass,
      phase_state: a.phaseState,
      confidence_pct: a.confidence,
      area_m2: Math.round(a.areaM2),
      mean_z_struct: Number(a.metrics.meanZStruct.toFixed(2)),
      mean_z_div: Number(a.metrics.meanZDiv.toFixed(2)),
      mean_coherence_20m: Number(a.metrics.meanCoh.toFixed(3)),
      delta_l_hh_db: Number(a.metrics.meanDLhh.toFixed(2)),
      delta_s_vol_db: Number(a.metrics.meanDSvol.toFixed(2)),
      recommended_cue_sensor: 'Sub-meter X-Band SAR (Capella/Umbra/ICEYE) or High-Res Optical (Cartosat-3)',
    },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [r6(minLon), r6(minLat)],
          [r6(maxLon), r6(minLat)],
          [r6(maxLon), r6(maxLat)],
          [r6(minLon), r6(maxLat)],
          [r6(minLon), r6(minLat)],
        ],
      ],
    },
  };
}

export function buildGeoJSON(
  alerts: Alert[],
  cfg: ScenarioConfig,
  opts: { cycle: number; beta: number; cueEfficiency: number; generatedAt?: Date }
): GeoJSONExport {
  const degPerMLat = 1 / 111320;
  const degPerMLon = 1 / (111320 * Math.cos((cfg.originLat * Math.PI) / 180));

  return {
    type: 'FeatureCollection',
    name: 'AEGIS_SAR_FOPEN_TIP_AND_CUE',
    metadata: {
      generated_utc: (opts.generatedAt ?? new Date()).toISOString(),
      reference_cycle: CYCLES[0].date,
      active_cycle: CYCLES[opts.cycle].date,
      l_band_source: 'NASA ASF DAAC L2_GCOV & L2_GUNW (CRID P05036)',
      s_band_source: 'ISRO Bhoonidhi L2_S_GCOV (Baseline v1.4.0, CRID P00500)',
      joint_observation_only: true,
      fitted_beta_slope: Number(opts.beta.toFixed(3)),
      cue_efficiency_pct: opts.cueEfficiency,
      scenario: cfg.slug,
      aoi: cfg.aoiName,
    },
    features: alerts.map((a) => alertToFeature(a, cfg, degPerMLat, degPerMLon)),
  };
}

/** Re-export so callers can build handoff payloads without importing physics. */
export type { EngineParams };
