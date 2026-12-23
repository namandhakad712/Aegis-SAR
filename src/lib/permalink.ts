/**
 * Shareable workstation permalinks — the full evaluation state (scenario,
 * cycle, layer, gates, thresholds, stress) round-trips through the query
 * string so any configuration can be linked in ops channels and restored
 * exactly in a fresh tab.
 *
 * Encodings:
 *   s  = scenario slug            c  = cycle 0..3
 *   l  = layer id                 g  = gates as 5-char bitmask (g1..g5)
 *   z  = thresholds "zStruct,zDiv,minAreaM2"
 *   st = stress as 2-char bitmask (monsoon, deadStripe)
 */

import type { GatesConfig, LayerId, StressConfig, ThresholdsConfig } from '@/lib/physics/types';

export function encodeGates(g: GatesConfig): string {
  return (
    (g.g1 ? '1' : '0') +
    (g.g2 ? '1' : '0') +
    (g.g3 ? '1' : '0') +
    (g.g4 ? '1' : '0') +
    (g.g5 ? '1' : '0')
  );
}

export function decodeGates(s: string): Partial<GatesConfig> {
  if (!/^[01]{5}$/.test(s)) return {};
  return {
    g1: s[0] === '1',
    g2: s[1] === '1',
    g3: s[2] === '1',
    g4: s[3] === '1',
    g5: s[4] === '1',
  };
}

export function decodeStress(s: string): Partial<StressConfig> | null {
  if (!/^[01]{2}$/.test(s)) return null;
  return { monsoonRain: s[0] === '1', deadStripe: s[1] === '1' };
}

export interface WorkstationState {
  scenarioSlug: string;
  cycle: number;
  layer: LayerId;
  gates: GatesConfig;
  thresholds: ThresholdsConfig;
  stress: StressConfig;
}

export function buildWorkstationQuery(state: WorkstationState): string {
  const q = new URLSearchParams({
    s: state.scenarioSlug,
    c: String(state.cycle),
    l: state.layer,
    g: encodeGates(state.gates),
    z: `${state.thresholds.zStruct.toFixed(1)},${state.thresholds.zDiv.toFixed(1)},${String(
      state.thresholds.minAreaM2
    )}`,
    st: (state.stress.monsoonRain ? '1' : '0') + (state.stress.deadStripe ? '1' : '0'),
  });
  return q.toString();
}

export function buildWorkstationUrl(state: WorkstationState): string {
  return `/?${buildWorkstationQuery(state)}`;
}
