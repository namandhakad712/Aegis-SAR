/**
 * Tuned pipeline configuration export (pipeline_config.json).
 * Captures the live engine state as a machine-executable data contract.
 */

import type { EngineParams } from '@/lib/physics/types';

export const ENGINE_VERSION = '3.0.0';

export function buildPipelineConfig(params: EngineParams) {
  const { gates, thresholds } = params;
  return {
    engine: 'AEGIS-SAR Dual-Band L+S FOPEN Tip-and-Cue',
    version: ENGINE_VERSION,
    data_contract: {
      asf_l_band: {
        products: ['NISAR_L2_PR_GCOV', 'NISAR_L2_PR_GUNW'],
        required_crid: 'P05036',
        joint_observation_filter: true,
        exclude_instrument_gap: ['2026-07-27', '2026-08-10'],
        gcov_paths: [
          '/science/LSAR/GCOV/grids/frequencyA/HHHH',
          '/science/LSAR/GCOV/grids/frequencyA/HVHV',
          '/science/LSAR/GCOV/grids/frequencyA/mask',
          '/science/LSAR/GCOV/grids/frequencyA/numberOfLooks',
        ],
        gunw_coherence_20m_path:
          '/science/LSAR/GUNW/grids/frequencyA/wrappedInterferogram/HH/coherenceMagnitude',
        gunw_mask_path:
          '/science/LSAR/GUNW/grids/frequencyA/wrappedInterferogram/mask',
      },
      bhoonidhi_s_band: {
        product: 'L2_S_GCOV',
        baseline: 'v1.4.0',
        required_crid: 'P00500',
        supported_modes: ['DUAL_HH_HV', 'COMPACT_CR'],
        compact_pol_decomposition: 'Raney_Stokes_m_chi',
      },
    },
    common_grid: {
      projection: 'UTM_AUTO',
      posting_m: 20,
      orbit_lock: 'STRICT_SAME_TRACK_FRAME_DIRECTION',
    },
    confounder_gates: {
      gate_1_geometry_and_dead_range: { enabled: gates.g1, max_slope_deg: 30, min_looks: 4 },
      gate_2_annulus_rain_detrend: { enabled: gates.g2, window_km: 2.0, fit_beta_bounds: [0.45, 1.25] },
      gate_3_temporal_persistence: { enabled: gates.g3, min_consecutive_cycles: 2 },
      gate_4_osm_and_cropland_mask: {
        enabled: gates.g4,
        osm_buffer_m: 40,
        exclude_worldcover_classes: [40, 80],
      },
      gate_5_morphology_and_area: {
        enabled: gates.g5,
        min_area_m2: thresholds.minAreaM2,
        linear_fill_ratio_max: 0.42,
      },
    },
    detection_thresholds: {
      z_struct_min: thresholds.zStruct,
      z_div_min: thresholds.zDiv,
      clearing_delta_lhv_db_max: -1.9,
      clearing_delta_svol_db_max: -1.9,
      relock_coherence_min: 0.62,
    },
  };
}
