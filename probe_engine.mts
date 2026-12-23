import { runDetectionEngine, evaluatePair } from './src/lib/physics/engine';
import { SCENARIOS } from './src/lib/physics/scenarios';
import { buildScene } from './src/lib/physics/scene';
import { DEFAULT_GATES, DEFAULT_THRESHOLDS, DEFAULT_STRESS } from './src/lib/physics/types';
const cfg = SCENARIOS[0];
const scene = buildScene(cfg);
for (const cyc of [1, 2, 3]) {
  const r = evaluatePair(scene, cyc, true, { gates: DEFAULT_GATES, thresholds: DEFAULT_THRESHOLDS, stress: DEFAULT_STRESS });
  console.log('TS cycle', cyc, 'beta', r.beta);
}
const full = runDetectionEngine(scene, 3, { gates: DEFAULT_GATES, thresholds: DEFAULT_THRESHOLDS, stress: DEFAULT_STRESS });
console.log('TS full engine cycle3: beta', full.beta, 'alerts', full.alerts.length);
for (const a of full.alerts) console.log(a.id, a.alertClass, a.phaseState, 'conf', a.confidence, 'area', a.areaM2, 'cen', a.centroid.px.toFixed(1), a.centroid.py.toFixed(1));
