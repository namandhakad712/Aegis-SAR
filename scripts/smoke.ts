/**
 * Engine smoke test: verifies the ported physics kernel reproduces the
 * prototype detection behavior before we build anything on top of it.
 * Run: npx tsx scripts/smoke.ts
 */

import {
  DEFAULT_GATES,
  DEFAULT_STRESS,
  DEFAULT_THRESHOLDS,
  GRID_H,
  GRID_W,
  SCENARIOS,
  buildScene,
  runDetectionEngine,
} from '../src/lib/physics/index';

const dump = (label: string, v: unknown) => console.log(`  ${label}:`, v);

function checkScenario(slug: string) {
  const cfg = SCENARIOS.find((s) => s.slug === slug)!;
  const scene = buildScene(cfg);
  const params = {
    gates: { ...DEFAULT_GATES },
    thresholds: { ...DEFAULT_THRESHOLDS },
    stress: { ...DEFAULT_STRESS },
  };

  console.log(`\n=== ${cfg.name} (${slug}) ===`);
  const r = runDetectionEngine(scene, 3, params);
  dump('beta', r.beta.toFixed(3));
  dump('cueEfficiency %', r.cueEfficiency);
  dump('elapsedMs', r.elapsedMs);
  dump('alerts', r.alerts.map((a) => `${a.id} ${a.alertClass} ${a.phaseState} conf=${a.confidence}% area=${Math.round(a.areaM2)}m2 centroid=(${a.centroid.px.toFixed(1)},${a.centroid.py.toFixed(1)})`));

  // Alert centroids should fall inside the intended benchmark target zones
  const t = cfg.targets;
  const sub = r.alerts.find((a) => a.alertClass === 'SUB_CANOPY_STRUCTURE');
  if (sub) {
    const inZone = sub.centroid.px >= t.subCanopy.rect.x0 - 1 && sub.centroid.px <= t.subCanopy.rect.x1 + 1
      && sub.centroid.py >= t.subCanopy.rect.y0 - 1 && sub.centroid.py <= t.subCanopy.rect.y1 + 1;
    dump('subCanopy alert inside planted rect', inZone);
    dump('subCanopy phase', sub.phaseState);
    dump('subCanopy meanCoh', sub.metrics.meanCoh.toFixed(3));
  } else {
    dump('!! MISSING sub-canopy alert', '');
  }

  const pad = r.alerts.find((a) => a.alertClass === 'CANOPY_CLEARING_PAD');
  if (pad) dump('pad centroid', `(${pad.centroid.px.toFixed(1)},${pad.centroid.py.toFixed(1)}) vs circle c=(${t.clearingPad.circle.cx},${t.clearingPad.circle.cy})`);
  else dump('!! MISSING clearing pad alert', '');

  const corridor = r.alerts.find((a) => a.alertClass === 'LINEAR_CORRIDOR_CUT');
  if (corridor) dump('corridor centroid', `(${corridor.centroid.px.toFixed(1)},${corridor.centroid.py.toFixed(1)})`);
  else dump('!! MISSING linear corridor alert', '');

  // Adversarial: monsoon + gate2 ON should keep alert count ~stable; gate2 OFF explodes
  const withRain = runDetectionEngine(scene, 3, {
    ...params,
    stress: { monsoonRain: true, deadStripe: false },
  });
  const withRainG2off = runDetectionEngine(scene, 3, {
    ...params,
    gates: { ...DEFAULT_GATES, g2: false },
    stress: { monsoonRain: true, deadStripe: false },
  });
  dump('monsoon G2on alert count', withRain.alerts.length);
  dump('monsoon G2off alert count', withRainG2off.alerts.length);
  dump('monsoon G2off rejectedPx', withRainG2off.rejectedPx);

  // Dead stripe + gate1 ON vs OFF
  const stripe = runDetectionEngine(scene, 3, {
    ...params,
    stress: { monsoonRain: false, deadStripe: true },
  });
  const stripeG1off = runDetectionEngine(scene, 3, {
    ...params,
    gates: { ...DEFAULT_GATES, g1: false },
    stress: { monsoonRain: false, deadStripe: true },
  });
  dump('stripe G1on alert count', stripe.alerts.length);
  dump('stripe G1off alert count', stripeG1off.alerts.length);

  // Gate 3 OFF should reveal the transient trap alert
  const g3off = runDetectionEngine(scene, 3, {
    ...params,
    gates: { ...DEFAULT_GATES, g3: false },
  });
  const transient = g3off.alerts.find(
    (a) =>
      a.centroid.px >= t.transientTrap.rect.x0 - 1 &&
      a.centroid.px <= t.transientTrap.rect.x1 + 1 &&
      a.centroid.py >= t.transientTrap.rect.y0 - 1 &&
      a.centroid.py <= t.transientTrap.rect.y1 + 1
  );
  dump('G3off transient-trap alert found', transient ? `${transient.id} ${transient.alertClass}` : 'none');
  dump('G3off total alerts', g3off.alerts.length);

  // Determinism
  const scene2 = buildScene(cfg);
  const r2 = runDetectionEngine(scene2, 3, params);
  let identical = true;
  for (let i = 0; i < GRID_W * GRID_H; i++) {
    if (r.finalCls[i] !== r2.finalCls[i] || Math.abs(r.zStruct[i] - r2.zStruct[i]) > 1e-9) {
      identical = false;
      break;
    }
  }
  dump('deterministic re-run identical', identical);
}

for (const s of SCENARIOS) checkScenario(s.slug);
console.log('\nSmoke complete. Grid', GRID_W, 'x', GRID_H);
