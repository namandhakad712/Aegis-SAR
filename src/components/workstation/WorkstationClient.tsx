'use client';

/**
 * WorkstationClient — the tactical 3-column workstation.
 *
 * Port of the v2.6 prototype layout, upgraded for the production platform:
 *  - scenario selector (3 benchmark sectors from the kernel registry)
 *  - layer switcher, cycle scrubber, 5-gate toggles + threshold sliders
 *  - KPI strip, canvas viewer (drag/wheel/touch), ranked alert queue,
 *    physics inspector with 4-cycle sparkline
 *  - adversarial stress injectors (monsoon, S-SAR dead gap)
 *  - Save Run (persisted via POST /api/runs), Save Preset, AI Handoff Pack
 *
 * The physics runs locally in-browser (the same isomorphic kernel the
 * server executes) for zero-latency interactivity; persistence and export
 * REST calls use the server as the authoritative record.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import SarCanvas, { type SarCanvasHandle } from './SarCanvas';
import ProfileSparkline from './ProfileSparkline';
import HandoffModal from './HandoffModal';
import DiscoveryPanel from './DiscoveryPanel';
import { ToastStack, copyTextSafe, downloadFile, useToasts } from './Toast';
import { ViewportErrorBoundary } from './ErrorBoundary';
import { decodeGates, decodeStress, encodeGates } from '@/lib/permalink';
import { buildGeoJSON } from '@/lib/export';
import { buildScene, runDetectionEngine, SCENARIOS } from '@/lib/physics';
import {
  CYCLES,
  DEFAULT_GATES,
  DEFAULT_STRESS,
  DEFAULT_THRESHOLDS,
  GRID_H,
  GRID_W,
  LAYERS,
  PIXEL_M,
  type Alert,
  type EngineParams,
  type GatesConfig,
  type LayerId,
  type ScenarioConfig,
  type ThresholdsConfig,
} from '@/lib/physics/types';
import type { PresetDTO } from '@/lib/runs/service';
import type { RunDetailDTO } from '@/lib/runs/transport';

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

interface ProbeState {
  gx: number;
  gy: number;
  active: boolean;
}

const GATE_INFO: { id: keyof GatesConfig; name: string; desc: string }[] = [
  { id: 'g1', name: 'Gate 1: Geometry & Dead-Range', desc: 'Masks slope >30°, water, S-SAR gaps' },
  { id: 'g2', name: 'Gate 2: Annulus Rain Detrend', desc: '2 km median filter + β(L-S) slope fit' },
  { id: 'g3', name: 'Gate 3: 2-Cycle Persistence', desc: 'Kills 1-pass wind/speckle (≥24 days)' },
  { id: 'g4', name: 'Gate 4: OSM & Cropland Mask', desc: 'Excludes known roads, river, farms' },
  { id: 'g5', name: 'Gate 5: Morphology & Min Area', desc: 'Cluster ≥600 m² & linear aspect vote' },
];

const PHYSICAL_ATTRIBUTION: Record<Alert['alertClass'], string> = {
  SUB_CANOPY_STRUCTURE:
    'Strong L-band HH double-bounce surge (+6 dB) with intact S-band m-χ upper canopy volume. Indicates vertical metal/concrete geometry concealed beneath trees.',
  LINEAR_CORRIDOR_CUT:
    'Elongated low-fill clearing geometry across L-HV, S-Vol, and 20m coherence. Matches new mountain track or corridor excavation.',
  CANOPY_CLEARING_PAD:
    'Compact high-drop clearing across both L-HV and S-band upper canopy with sharp coherence collapse. Matches helipad or staging apron.',
};

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function WorkstationClient() {
  /* ---- mounted guard: the engine reads Date.now() and must only run on
         the client (prerender-safe; hydration then re-attaches instantly) ---- */
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  /* ---- engine state ---- */
  const [scenarioSlug, setScenarioSlug] = useState(SCENARIOS[0].slug);
  const scenario: ScenarioConfig = useMemo(
    () => SCENARIOS.find((s) => s.slug === scenarioSlug) ?? SCENARIOS[0],
    [scenarioSlug]
  );
  const [cycle, setCycle] = useState(3);
  const [layer, setLayer] = useState<LayerId>('FUSED_ISR');
  const [overlays, setOverlays] = useState({ alerts: true, masks: true, grid: true });
  const [gates, setGates] = useState<GatesConfig>({ ...DEFAULT_GATES });
  const [thresholds, setThresholds] = useState<ThresholdsConfig>({ ...DEFAULT_THRESHOLDS });
  const [stress, setStress] = useState({ ...DEFAULT_STRESS });
  const [selectedAlertId, setSelectedAlertId] = useState<string | null>(null);
  const [probe, setProbe] = useState<ProbeState>({ gx: 61, gy: 36, active: false });
  const [scaleMeters, setScaleMeters] = useState(400);
  const [handoffOpen, setHandoffOpen] = useState(false);
  /* top-level view switcher: ops console vs real-data discovery tab */
  const [view, setView] = useState<'ops' | 'realdata'>('ops');
  /* mount-once flag: the real-data panel lazy-mounts on first activation
     so the ops view stays untouched until the tab is actually used */
  const [realdataMounted, setRealdataMounted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [savingRun, setSavingRun] = useState(false);
  const [presets, setPresets] = useState<PresetDTO[]>([]);
  const [presetName, setPresetName] = useState('');
  const canvasRef = useRef<SarCanvasHandle | null>(null);
  const { toasts, showToast } = useToasts();
  const [urlReady, setUrlReady] = useState(false);

  /* ---- deterministic evaluation (client kernel — identical to server).
         buildScene is deterministic and prerender-safe, but the engine
         clocks wall time (elapsedMs), so it only runs post-mount. ---- */
  const scene = useMemo(() => buildScene(scenario), [scenario]);
  const params: EngineParams = useMemo(
    () => ({ gates, thresholds, stress }),
    [gates, thresholds, stress]
  );
  const result = useMemo(
    () => (mounted ? runDetectionEngine(scene, cycle, params) : null),
    [mounted, scene, cycle, params]
  );

  const selectedAlert = useMemo(
    () => result?.alerts.find((a) => a.id === selectedAlertId) ?? null,
    [result, selectedAlertId]
  );

  /* ---- pixel probe readout ---- */
  const probeReadout = useMemo(() => {
    if (!probe.active || !result) return null;
    const x = Math.max(0, Math.min(GRID_W - 1, probe.gx));
    const y = Math.max(0, Math.min(GRID_H - 1, probe.gy));
    const i = y * GRID_W + x;
    const lat = (scenario.originLat - y * PIXEL_M * (1 / 111320)).toFixed(4);
    const lon = (
      scenario.originLon +
      x * PIXEL_M * (1 / (111320 * Math.cos((scenario.originLat * Math.PI) / 180)))
    ).toFixed(4);
    let status = `Forest (${scene.slopeDeg[i].toFixed(0)}°)`;
    if (result.deadGapMask[i]) status = 'S-SAR Dead Gap';
    else if (scene.isLayover[i]) status = `Layover (${scene.slopeDeg[i].toFixed(0)}°)`;
    else if (scene.isWater[i]) status = 'River Water';
    else if (scene.isOsmRoad[i]) status = 'OSM Highway';
    else if (scene.isCropland[i]) status = 'Cropland (Masked)';
    else if (result.finalCls[i] === 1) status = 'SUB-CANOPY ALERT';
    else if (result.finalCls[i] === 2) status = 'CLEARING ALERT';
    return {
      coord: `${lat}°N, ${lon}°E`,
      lband: `${result.rawLhh[i].toFixed(1)} / ${result.rawLhv[i].toFixed(1)}`,
      sband: `${result.rawSvol[i].toFixed(1)} dB`,
      coh: result.rawCoh[i].toFixed(2),
      z: `${result.zStruct[i].toFixed(2)} / ${result.zDiv[i].toFixed(2)}`,
      status,
    };
  }, [probe, scenario, scene, result]);

  /* ---- cycle auto-play ---- */
  useEffect(() => {
    if (!playing) return;
    const t = window.setInterval(() => {
      setCycle((c) => (c + 1) % 4);
    }, 1600);
    return () => window.clearInterval(t);
  }, [playing]);

  /* ---- presets fetch ---- */
  const refreshPresets = useCallback(async () => {
    try {
      const res = await fetch('/api/presets');
      if (res.ok) {
        const data = (await res.json()) as { presets: PresetDTO[] };
        setPresets(data.presets);
      }
    } catch {
      /* non-fatal: presets are an enhancement */
    }
  }, []);

  useEffect(() => {
    void refreshPresets();
  }, [refreshPresets]);

  /* ---- shareable permalinks: hydrate the full evaluation state from the
         URL once after mount, then keep the address bar in sync (debounced
         replaceState — every configuration is linkable in ops channels) ---- */
  useEffect(() => {
    if (!mounted) return;
    const q = new URLSearchParams(window.location.search);
    const s = q.get('s');
    if (s && SCENARIOS.some((x) => x.slug === s)) setScenarioSlug(s);
    const c = q.get('c');
    if (c !== null && /^[0-3]$/.test(c)) setCycle(Number(c));
    const l = q.get('l');
    if (l && LAYERS.some((x) => x.id === l)) setLayer(l as LayerId);
    const g = q.get('g');
    if (g) setGates((prev) => ({ ...prev, ...decodeGates(g) }));
    const z = q.get('z');
    if (z) {
      const [zs, zd, ma] = z.split(',').map(Number);
      setThresholds((prev) => ({
        zStruct: Number.isFinite(zs) ? Math.min(4.5, Math.max(1.5, zs)) : prev.zStruct,
        zDiv: Number.isFinite(zd) ? Math.min(4, Math.max(1.2, zd)) : prev.zDiv,
        minAreaM2: Number.isFinite(ma) ? Math.min(2400, Math.max(400, ma)) : prev.minAreaM2,
      }));
    }
    const st = q.get('st');
    if (st) {
      const decoded = decodeStress(st);
      if (decoded) setStress((prev) => ({ ...prev, ...decoded }));
    }
    setUrlReady(true);
  }, [mounted]);

  useEffect(() => {
    if (!mounted || !urlReady) return;
    const t = window.setTimeout(() => {
      const q = new URLSearchParams({
        s: scenarioSlug,
        c: String(cycle),
        l: layer,
        g: encodeGates(gates),
        z: `${thresholds.zStruct.toFixed(1)},${thresholds.zDiv.toFixed(1)},${thresholds.minAreaM2}`,
        st: `${stress.monsoonRain ? '1' : '0'}${stress.deadStripe ? '1' : '0'}`,
      });
      window.history.replaceState(null, '', `/?${q.toString()}`);
    }, 400);
    return () => window.clearTimeout(t);
  }, [mounted, urlReady, scenarioSlug, cycle, layer, gates, thresholds, stress]);

  /* ---- actions ---- */
  const resetDefaults = useCallback(() => {
    setGates({ ...DEFAULT_GATES });
    setThresholds({ ...DEFAULT_THRESHOLDS });
    showToast('All 5 confounder gates reset to validated defaults.', 'cyan');
  }, [showToast]);

  const toggleStress = useCallback(
    (key: 'monsoonRain' | 'deadStripe') => {
      setStress((s) => {
        const next = { ...s, [key]: !s[key] };
        if (key === 'monsoonRain') {
          showToast(
            next.monsoonRain
              ? 'Injected +2.9 dB Monsoon Cell — toggle Gate 2 to test Rain Killer!'
              : 'Monsoon rain cell cleared.',
            next.monsoonRain ? 'amber' : 'cyan'
          );
        } else {
          showToast(
            next.deadStripe
              ? 'Injected S-SAR transmit dead-range stripe — toggle Gate 1 to test masking!'
              : 'S-SAR dead-range stripe cleared.',
            next.deadStripe ? 'amber' : 'cyan'
          );
        }
        return next;
      });
    },
    [showToast]
  );

  const saveRun = useCallback(async () => {
    if (!result) return;
    setSavingRun(true);
    try {
      const res = await fetch('/api/runs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          scenarioSlug: scenario.slug,
          cycle,
          gates,
          thresholds,
          stress,
          notes: `${scenario.name} · ${CYCLES[cycle].code} · ${result.alerts.length} cues · β=${result.beta.toFixed(2)}`,
        }),
      });
      if (!res.ok) throw new Error(await res.text());
      const saved = (await res.json()) as RunDetailDTO;
      showToast(`Run persisted (id ${saved.savedRunId?.slice(0, 10)}…) — visible in Run History.`, 'emerald');
    } catch {
      showToast('Failed to save run — check that the database is seeded.', 'rose');
    } finally {
      setSavingRun(false);
    }
  }, [scenario, cycle, gates, thresholds, stress, result, showToast]);

  const savePreset = useCallback(async () => {
    const name = presetName.trim();
    if (name.length < 2) {
      showToast('Preset name must be at least 2 characters.', 'amber');
      return;
    }
    try {
      const res = await fetch('/api/presets', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, gates, thresholds }),
      });
      if (!res.ok) throw new Error();
      setPresetName('');
      await refreshPresets();
      showToast(`Preset "${name}" saved to the shared registry.`, 'emerald');
    } catch {
      showToast('Failed to save preset.', 'rose');
    }
  }, [presetName, gates, thresholds, refreshPresets, showToast]);

  const applyPreset = useCallback(
    (p: PresetDTO) => {
      setGates({ ...p.gates });
      setThresholds({ ...p.thresholds });
      showToast(`Applied preset "${p.name}".`, 'cyan');
    },
    [showToast]
  );

  const deletePreset = useCallback(
    async (id: string) => {
      try {
        const res = await fetch(`/api/presets/${id}`, { method: 'DELETE' });
        if (!res.ok) throw new Error();
        await refreshPresets();
        showToast('Preset removed.', 'cyan');
      } catch {
        showToast('Failed to delete preset.', 'rose');
      }
    },
    [refreshPresets, showToast]
  );

  const copySingleTargetGeo = useCallback(
    async (alert: Alert) => {
      if (!result) return;
      const geo = JSON.stringify(
        buildGeoJSON([alert], scenario, {
          cycle,
          beta: result.beta,
          cueEfficiency: result.cueEfficiency,
        })
      );
      const ok = await copyTextSafe(geo);
      showToast(
        ok ? `Copied ${alert.id} Tasking GeoJSON to clipboard!` : 'Clipboard blocked by browser.',
        ok ? 'cyan' : 'rose'
      );
    },
    [scenario, cycle, result, showToast]
  );

  /* ---- derived HUD ---- */
  const subCanopyCount = result?.alerts.filter((a) => a.alertClass === 'SUB_CANOPY_STRUCTURE').length ?? 0;
  const hudBadges = (
    <>
      {stress.monsoonRain && (
        <span
          className={`px-2.5 py-1 rounded-lg text-[10px] font-mono ${
            gates.g2
              ? 'bg-emerald-950/90 border border-emerald-500/50 text-emerald-300'
              : 'bg-rose-950/90 border border-rose-500/60 text-rose-300 animate-pulse'
          }`}
        >
          {gates.g2 ? 'MONSOON +2.9dB: DETRENDED (GATE 2)' : 'MONSOON +2.9dB: UNFILTERED NOISE!'}
        </span>
      )}
      {stress.deadStripe && (
        <span
          className={`px-2.5 py-1 rounded-lg text-[10px] font-mono ${
            gates.g1
              ? 'bg-amber-950/90 border border-amber-500/50 text-amber-300'
              : 'bg-rose-950/90 border border-rose-500/60 text-rose-300 animate-pulse'
          }`}
        >
          {gates.g1 ? 'S-SAR DEAD GAP: MASKED (GATE 1)' : 'S-SAR DEAD GAP: FALSE STRIPE!'}
        </span>
      )}
    </>
  );

  /* =================================================================== */
  /* Render                                                              */
  /* =================================================================== */

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      {/* ============ TOP COMMAND HEADER ============ */}
      <header className="sticky top-0 z-30 bg-slate-950/90 backdrop-blur-md border-b border-slate-800/90 px-3 sm:px-5 py-2.5">
        <div className="max-w-[1920px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500/20 to-emerald-500/20 border border-cyan-500/40 flex items-center justify-center shadow-lg shadow-cyan-500/10 shrink-0">
              <svg className="w-5 h-5 text-cyan-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="12" cy="12" r="9" className="opacity-40" />
                <circle cx="12" cy="12" r="5" className="opacity-70" />
                <g className="animate-radar" style={{ transformOrigin: '12px 12px', transformBox: 'view-box' }}>
                  <path d="M12 12L19 5" strokeLinecap="round" />
                </g>
                <circle cx="12" cy="12" r="1.5" fill="currentColor" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-sm sm:text-base font-bold tracking-tight text-white">
                  AEGIS-SAR <span className="text-cyan-400 font-mono text-xs font-semibold">// FOPEN TIP-AND-CUE v3.0</span>
                </h1>
                <span className="px-2 py-0.5 text-[10px] font-mono font-semibold uppercase tracking-wider rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  DUAL-USE BENCHMARK
                </span>
              </div>
              <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400 flex-wrap mt-0.5">
                <span className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 text-cyan-400 dot-live" />
                  ASF L2-GCOV (CRID P05036)
                </span>
                <span className="text-slate-600">|</span>
                <span className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-violet-400 text-violet-400 dot-live" />
                  BHOONIDHI S2-GCOV (CRID P00500)
                </span>
                <span className="hidden md:inline text-slate-600">|</span>
                <span className="hidden md:inline text-slate-400">
                  TRACK {scenario.track} • FRAME {scenario.frame} • JOINT_OBS=TRUE • 20m UTM
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              aria-pressed={stress.monsoonRain}
              onClick={() => toggleStress('monsoonRain')}
              className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all flex items-center gap-1.5 ${
                stress.monsoonRain
                  ? 'bg-blue-500/20 border-blue-400 text-blue-200'
                  : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-blue-500/50 hover:text-blue-300'
              }`}
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M20 16.2A4.5 4.5 0 0 0 17.5 8h-1.8A7 7 0 1 0 4 14.9" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M8 19v2m4-4v4m4-2v2" strokeLinecap="round" />
              </svg>
              {stress.monsoonRain ? 'Monsoon Active (+2.9 dB)' : 'Inject Monsoon (+2.9 dB)'}
            </button>

            <button
              type="button"
              aria-pressed={stress.deadStripe}
              onClick={() => toggleStress('deadStripe')}
              className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all flex items-center gap-1.5 ${
                stress.deadStripe
                  ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                  : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-amber-500/50 hover:text-amber-300'
              }`}
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 3v18M8 3v18m8-18v18" strokeLinecap="round" strokeDasharray="2 3" />
              </svg>
              {stress.deadStripe ? 'S-SAR Dead Gap Active' : 'Inject S-SAR Dead Gap'}
            </button>

            <button
              type="button"
              onClick={saveRun}
              disabled={savingRun}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 transition-all flex items-center gap-1.5 disabled:opacity-50"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M17 21v-8H7v8M7 3v5h8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {savingRun ? 'Saving…' : 'Save Run'}
            </button>

            <button
              type="button"
              onClick={() => setHandoffOpen(true)}
              disabled={!result}
              title={result ? 'Build the AI Agent Handoff Pack' : 'Kernel evaluating — available after first render'}
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-slate-950 shadow-lg shadow-cyan-500/20 transition-all flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:from-cyan-500 disabled:hover:to-emerald-500"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M16 18l6-6-6-6M8 6l-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>AI Agent Handoff Pack</span>
            </button>
          </div>
        </div>
      </header>

      {/* ============ VIEW SWITCHER (tab idiom shared with HandoffModal) ============ */}
      <div className="max-w-[1920px] w-full mx-auto px-3 sm:px-4 pt-2.5">
        <div role="tablist" aria-label="Workstation views" className="flex gap-1 border-b border-slate-800">
          <button
            type="button"
            role="tab"
            id="view-tab-ops"
            aria-selected={view === 'ops'}
            aria-controls="view-panel-ops"
            onClick={() => setView('ops')}
            className={`px-4 py-2 text-xs font-semibold rounded-t-xl border-b-2 -mb-px transition-colors ${
              view === 'ops'
                ? 'border-cyan-400 text-cyan-300 bg-slate-950/60'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            TIP-AND-CUE
          </button>
          <button
            type="button"
            role="tab"
            id="view-tab-realdata"
            aria-selected={view === 'realdata'}
            aria-controls="view-panel-realdata"
            onClick={() => {
              setView('realdata');
              setRealdataMounted(true);
            }}
            className={`px-4 py-2 text-xs font-semibold rounded-t-xl border-b-2 -mb-px transition-colors ${
              view === 'realdata'
                ? 'border-cyan-400 text-cyan-300 bg-slate-950/60'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            REAL DATA
          </button>
        </div>
      </div>

      {/* ============ MAIN 3-COLUMN TACTICAL WORKSPACE ============ */}
      {/* Both panels stay in the DOM with a `hidden` toggle (Tailwind v4
          preflight enforces display:none): tab switches preserve the
          DiscoveryPanel state and each tab's aria-controls target exists. */}
      <main
        id="view-panel-ops"
        role="tabpanel"
        aria-labelledby="view-tab-ops"
        hidden={view !== 'ops'}
        className="flex-1 max-w-[1920px] w-full mx-auto p-3 sm:p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 lg:items-start"
      >
        {/* ============ LEFT: SCENARIO, LAYERS, CYCLES, GATES ============ */}
        <aside className="lg:col-span-3 flex flex-col gap-3 order-2 lg:order-1">
          {/* Scenario selector */}
          <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3.5 shadow-xl">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-sky-400" />
                Benchmark Scenario
              </h2>
              <Link href="/runs" className="text-[10px] font-mono text-cyan-400 hover:text-cyan-300 underline">
                Run History →
              </Link>
            </div>
            <div className="grid gap-1.5">
              {SCENARIOS.map((s) => {
                const active = s.slug === scenario.slug;
                return (
                  <button
                    key={s.slug}
                    type="button"
                    aria-current={active ? 'true' : undefined}
                    onClick={() => {
                      setScenarioSlug(s.slug);
                      setSelectedAlertId(null);
                      canvasRef.current?.resetView();
                    }}
                    className={`text-left p-2 rounded-xl border transition-all ${
                      active
                        ? 'bg-cyan-500/15 border-cyan-400/70 text-white shadow-inner'
                        : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700 hover:bg-slate-900'
                    }`}
                  >
                    <div className="text-[11px] font-semibold leading-tight">{s.name}</div>
                    <div className={`text-[9px] font-mono mt-0.5 ${active ? 'text-cyan-300' : 'text-slate-400'}`}>
                      TRACK {s.track} · FRAME {s.frame}
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[10px] font-mono text-slate-400 leading-relaxed">
              {scenario.description}
            </p>
          </section>

          {/* Layer switcher */}
          <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3.5 shadow-xl">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                Sensor Layers
              </h2>
              <span className="text-[10px] font-mono text-cyan-300 bg-cyan-500/10 border border-cyan-500/25 px-2 py-0.5 rounded-lg">
                {layer}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {LAYERS.map((l) => {
                const active = l.id === layer;
                return (
                  <button
                    key={l.id}
                    type="button"
                    aria-current={active ? 'true' : undefined}
                    onClick={() => setLayer(l.id)}
                    className={`text-left p-2 rounded-xl border transition-all ${
                      active
                        ? 'bg-cyan-500/15 border-cyan-400/70 text-white shadow-inner'
                        : 'bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700 hover:bg-slate-900'
                    }`}
                  >
                    <div className="text-[11px] font-semibold leading-tight">{l.name}</div>
                    <div className={`text-[9px] font-mono mt-0.5 ${active ? 'text-cyan-300' : 'text-slate-400'}`}>{l.sub}</div>
                  </button>
                );
              })}
            </div>
            <div className="mt-3 pt-2.5 border-t border-slate-800 flex flex-wrap gap-2">
              {(
                [
                  ['alerts', 'Cue Overlays', 'accent-cyan-400'],
                  ['masks', 'Gate Masks', 'accent-amber-400'],
                  ['grid', 'UTM Grid', 'accent-slate-400'],
                ] as const
              ).map(([key, label, accent]) => (
                <label
                  key={key}
                  className="flex items-center gap-1.5 text-[11px] font-mono text-slate-300 cursor-pointer bg-slate-950/70 px-2.5 py-1.5 rounded-lg border border-slate-800 hover:border-slate-700 transition-colors"
                >
                  <input
                    type="checkbox"
                    checked={overlays[key]}
                    onChange={(e) => setOverlays((o) => ({ ...o, [key]: e.target.checked }))}
                    className={`rounded h-4 w-4 ${accent}`}
                  />
                  {label}
                </label>
              ))}
            </div>
          </section>

          {/* Cycle scrubber */}
          <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3.5 shadow-xl">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-cyan-400" />
                12-Day Repeat Stack
              </h2>
              <button
                type="button"
                aria-pressed={playing}
                onClick={() => setPlaying((p) => !p)}
                className="text-[11px] font-mono font-semibold px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 transition-colors"
              >
                <span aria-hidden="true">{playing ? '❚❚ ' : '▶ '}</span>
                {playing ? 'Pause' : 'Play Stack'}
              </button>
            </div>
            <div className="grid grid-cols-4 gap-1.5 mb-2.5">
              {CYCLES.map((c) => {
                const active = c.id === cycle;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-current={active ? 'true' : undefined}
                    onClick={() => {
                      setPlaying(false);
                      setCycle(c.id);
                    }}
                    className={`py-2 px-1 rounded-xl border text-center transition-all ${
                      active
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 font-bold'
                        : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <div className="text-xs font-mono">{c.code}</div>
                    <div className="text-[9px] mt-0.5 truncate">{c.label}</div>
                  </button>
                );
              })}
            </div>
            <div className="text-[11px] text-slate-400 bg-slate-950/80 border border-slate-800/80 rounded-xl p-2.5 leading-relaxed font-mono">
              {CYCLES[cycle].desc}
            </div>
          </section>

          {/* 5-gate controls */}
          <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3.5 shadow-xl flex-1">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-400" />
                5-Gate Confounder Control
              </h2>
              <button type="button" onClick={resetDefaults} className="text-[10px] font-mono text-slate-400 hover:text-white underline">
                Reset Defaults
              </button>
            </div>
            <div className="space-y-2">
              {GATE_INFO.map((g) => (
                <label
                  key={g.id}
                  className="flex items-start justify-between gap-2 p-2 rounded-xl bg-slate-950/60 border border-slate-800 hover:border-slate-700 transition-colors cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-semibold text-slate-200">{g.name}</div>
                    <div className="text-[10px] text-slate-400">{g.desc}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={gates[g.id]}
                    onChange={(e) => setGates((gt) => ({ ...gt, [g.id]: e.target.checked }))}
                    className="mt-1 w-4 h-4 accent-cyan-400 cursor-pointer"
                  />
                </label>
              ))}
            </div>

            <div className="mt-3 pt-3 border-t border-slate-800 space-y-2.5">
              <div>
                <div className="flex justify-between text-[11px] font-mono mb-1">
                  <span className="text-slate-400">Z_struct min (CPR surge)</span>
                  <span className="text-rose-400 font-semibold">{thresholds.zStruct.toFixed(1)}σ</span>
                </div>
                <input
                  type="range"
                  min={1.5}
                  max={4.5}
                  step={0.1}
                  value={thresholds.zStruct}
                  aria-label="Z_struct minimum, sigma"
                  aria-valuetext={`${thresholds.zStruct.toFixed(1)} sigma`}
                  onChange={(e) => setThresholds((t) => ({ ...t, zStruct: parseFloat(e.target.value) }))}
                  className="w-full cursor-pointer [--range-accent:#f43f5e]"
                />
              </div>
              <div>
                <div className="flex justify-between text-[11px] font-mono mb-1">
                  <span className="text-slate-400">Z_div min (L−βS divergence)</span>
                  <span className="text-cyan-400 font-semibold">{thresholds.zDiv.toFixed(1)}σ</span>
                </div>
                <input
                  type="range"
                  min={1.2}
                  max={4.0}
                  step={0.1}
                  value={thresholds.zDiv}
                  aria-label="Z_div minimum, sigma"
                  aria-valuetext={`${thresholds.zDiv.toFixed(1)} sigma`}
                  onChange={(e) => setThresholds((t) => ({ ...t, zDiv: parseFloat(e.target.value) }))}
                  className="w-full cursor-pointer [--range-accent:#06b6d4]"
                />
              </div>
              <div>
                <div className="flex justify-between text-[11px] font-mono mb-1">
                  <span className="text-slate-400">Min cluster area</span>
                  <span className="text-amber-400 font-semibold">{thresholds.minAreaM2} m²</span>
                </div>
                <input
                  type="range"
                  min={400}
                  max={2400}
                  step={200}
                  value={thresholds.minAreaM2}
                  aria-label="Minimum cluster area, square meters"
                  aria-valuetext={`${thresholds.minAreaM2} square meters`}
                  onChange={(e) => setThresholds((t) => ({ ...t, minAreaM2: parseInt(e.target.value, 10) }))}
                  className="w-full cursor-pointer [--range-accent:#f59e0b]"
                />
              </div>
            </div>

            {/* Presets */}
            <div className="mt-3 pt-3 border-t border-slate-800 space-y-2">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Tuning Presets</div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder="Preset name…"
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-950/80 border border-slate-800 text-[11px] font-mono text-slate-200 placeholder:text-slate-600"
                />
                <button
                  type="button"
                  onClick={savePreset}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-cyan-500 hover:text-slate-950 text-cyan-300 border border-cyan-500/40 text-[10px] font-mono font-bold transition-colors"
                >
                  Save
                </button>
              </div>
              {presets.length > 0 && (
                <div className="space-y-1 max-h-32 overflow-y-auto pr-1">
                  {presets.map((p) => (
                    <div key={p.id} className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => applyPreset(p)}
                        className="flex-1 min-w-0 text-left px-2 py-1 rounded-lg bg-slate-950/70 border border-slate-800 hover:border-cyan-500/50 text-[10px] font-mono text-slate-300 truncate transition-colors"
                      >
                        {p.name} <span className="text-slate-600">z{p.thresholds.zStruct}/{p.thresholds.zDiv}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => deletePreset(p.id)}
                        className="p-1 rounded-lg bg-slate-950/70 border border-slate-800 text-slate-400 hover:text-rose-400 hover:border-rose-500/40 transition-colors"
                        aria-label={`Delete preset ${p.name}`}
                      >
                        <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" />
                        </svg>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </aside>

        {/* ============ CENTER: KPIs + CANVAS ============ */}
        {!result ? (
          <section className="lg:col-span-6 order-1 lg:order-2 flex items-center justify-center min-h-[420px]">
            <div
              className="font-mono text-[11px] text-slate-400 space-y-1.5"
              role="status"
              aria-label="Spinning up the dual-band physics kernel"
            >
              {[
                'LINK ASF L2-GCOV (P05036) .......... OK',
                'LINK BHOONIDHI S2-GCOV (P00500) .... OK',
                'KERNEL L+S FOPEN v3.0 .............. READY',
              ].map((line, i) => (
                <div key={line} className="animate-boot" style={{ animationDelay: `${i * 120}ms` }}>
                  {line}
                </div>
              ))}
            </div>
          </section>
        ) : (
        <section className="lg:col-span-6 flex flex-col gap-3 order-1 lg:order-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Cue Efficiency</div>
              <div className="text-lg sm:text-xl font-bold font-mono text-emerald-400 mt-0.5">{result.cueEfficiency.toFixed(2)}%</div>
              <div className="text-[10px] text-slate-400">Swath eliminated</div>
            </div>
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Active Cues</div>
              <div className="text-lg sm:text-xl font-bold font-mono text-rose-400 mt-0.5">{result.alerts.length}</div>
              <div className="text-[10px] text-slate-400">
                {cycle === 0 ? 'Baseline T0 (No delta)' : `${subCanopyCount} Sub-Canopy`}
              </div>
            </div>
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">L/S Fit Slope (β)</div>
              <div className="text-lg sm:text-xl font-bold font-mono text-cyan-400 mt-0.5">{result.beta.toFixed(2)}</div>
              <div className="text-[10px] text-slate-400">Engine: {result.elapsedMs} ms</div>
            </div>
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Noise Rejected</div>
              <div className="text-lg sm:text-xl font-bold font-mono text-amber-400 mt-0.5">
                {result.rejectedPx.toLocaleString()} px
              </div>
              <div className="text-[10px] text-slate-400">By 5-Gate filter</div>
            </div>
          </div>

          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl flex flex-col flex-1 min-h-[400px] sm:min-h-[520px]">
            <div className="px-3.5 py-2 bg-slate-950/90 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[11px] font-mono text-slate-300">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 text-emerald-400 dot-live" />
                {scenario.aoiName} · {CYCLES[cycle].code} ({CYCLES[cycle].date}) · {layer}
                <span className="hidden md:inline text-[10px] text-slate-400 border border-slate-800 rounded-lg px-2 py-0.5">
                  3.2 km × 2.4 km (160×120 @ 20m)
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={() => canvasRef.current?.zoomIn()} className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-mono text-slate-200 border border-slate-700" title="Zoom In" aria-label="Zoom in">
                  +
                </button>
                <button type="button" onClick={() => canvasRef.current?.zoomOut()} className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-mono text-slate-200 border border-slate-700" title="Zoom Out" aria-label="Zoom out">
                  −
                </button>
                <button type="button" onClick={() => canvasRef.current?.resetView()} className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-slate-300 border border-slate-700">
                  Reset View
                </button>
              </div>
            </div>

            <div className="relative flex flex-col flex-1">
              <ViewportErrorBoundary>
                <SarCanvas
                  ref={canvasRef}
                  scene={scene}
                  result={result}
                  layer={layer}
                  overlays={overlays}
                  selectedAlertId={selectedAlertId}
                  onProbe={(gx, gy, active) => setProbe({ gx, gy, active })}
                  onScaleM={setScaleMeters}
                />
              </ViewportErrorBoundary>

              {/* Tactical legend */}
              <div className="absolute top-3 left-3 pointer-events-none bg-slate-950/80 backdrop-blur-sm border border-slate-700/80 rounded-xl px-2.5 py-2 text-[10px] font-mono space-y-1 max-w-[210px]">
                <div className="text-slate-300 font-bold uppercase tracking-wider border-b border-slate-800 pb-1">Tactical Legend</div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-rose-500 border border-rose-300" />
                  <span className="text-rose-200">SUB_CANOPY_STRUCTURE</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-amber-400 border border-amber-200" />
                  <span className="text-amber-200">CANOPY_CLEARING_PAD</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-sky-400 border border-sky-200" />
                  <span className="text-sky-200">LINEAR_CORRIDOR_CUT</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-slate-500/60 border border-slate-400" />
                  <span className="text-slate-400">Layover / OSM Masked</span>
                </div>
              </div>

              {/* HUD badges */}
              <div className="absolute top-3 right-3 pointer-events-none flex flex-col items-end gap-1.5">{hudBadges}</div>

              {/* Scale bar */}
              <div className="absolute bottom-3 left-3 pointer-events-none bg-slate-950/80 backdrop-blur-sm border border-slate-700/70 rounded-lg px-2.5 py-1 text-[10px] font-mono text-slate-300 flex items-center gap-2">
                <div className="w-12 h-1.5 border-x border-b border-cyan-400" />
                <span>{scaleMeters >= 1000 ? `${(scaleMeters / 1000).toFixed(1)} km` : `${scaleMeters} m`}</span>
                <span className="text-slate-400">EPSG:32646</span>
              </div>

              <div className="hidden sm:block absolute bottom-3 right-3 pointer-events-none bg-slate-950/75 border border-slate-800 rounded-lg px-2.5 py-1 text-[10px] font-mono text-slate-400">
                Drag to pan · Wheel to zoom · Hover to probe
              </div>
            </div>

            {/* Pixel probe strip */}
            <div className="px-3.5 py-2.5 bg-slate-950 border-t border-slate-800 grid grid-cols-2 sm:grid-cols-6 gap-2 text-[11px] font-mono">
              <div>
                <span className="text-slate-400 block text-[9px] uppercase">Probe (WGS84)</span>
                <span className="text-slate-200">{probeReadout?.coord ?? '—'}</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase">L-HH / L-HV (dB)</span>
                <span className="text-cyan-300">{probeReadout?.lband ?? '—'}</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase">S-Vol P_v (dB)</span>
                <span className="text-violet-300">{probeReadout?.sband ?? '—'}</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase">ρ 20m</span>
                <span className="text-emerald-300">{probeReadout?.coh ?? '—'}</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase">Z_struct / Z_div</span>
                <span className="text-rose-300">{probeReadout?.z ?? '—'}</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[9px] uppercase">Terrain / Status</span>
                <span className="text-slate-300">{probeReadout?.status ?? '—'}</span>
              </div>
            </div>
          </div>
        </section>
        )}

        {/* ============ RIGHT: ALERT QUEUE + INSPECTOR ============ */}
        {!result ? (
          <aside className="lg:col-span-3 order-3" />
        ) : (
        <aside className="lg:col-span-3 flex flex-col gap-3 order-3">
          <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3.5 shadow-xl flex flex-col max-h-[330px]">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-rose-500 text-rose-500 dot-live" />
                Tip-and-Cue Alert Queue
              </h2>
              <span className="text-[10px] font-mono bg-rose-500/15 text-rose-300 border border-rose-500/30 px-2 py-0.5 rounded-lg">
                {result.alerts.length} Alert{result.alerts.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="space-y-2 overflow-y-auto pr-1 flex-1">
              {result.alerts.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 text-center text-xs text-slate-400 font-mono">
                  {cycle === 0
                    ? 'Baseline T0 active — advance to T1–T3 to inspect 12-day changes.'
                    : 'Zero anomalies passed all active confounder gates.'}
                </div>
              ) : (
                result.alerts.map((a) => {
                  const sel = a.id === selectedAlertId;
                  const badgeStyle =
                    a.alertClass === 'SUB_CANOPY_STRUCTURE'
                      ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                      : a.alertClass === 'LINEAR_CORRIDOR_CUT'
                        ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                        : 'bg-amber-500/20 text-amber-300 border-amber-500/40';
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        setSelectedAlertId(a.id);
                        canvasRef.current?.focusOnAlert(a);
                      }}
                      className={`w-full text-left p-2.5 rounded-xl border transition-all ${
                        sel
                          ? 'bg-slate-800/90 border-cyan-400/70 shadow-lg'
                          : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-xs font-bold text-white">{a.id}</span>
                        <span className={`px-1.5 py-0.5 text-[9px] font-mono rounded-md border ${badgeStyle}`}>
                          {a.alertClass}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono text-slate-400">
                        <span>
                          Conf: <strong className="text-slate-200">{a.confidence}%</strong>
                        </span>
                        <span>
                          Area: <strong className="text-slate-200">{a.areaM2.toLocaleString()} m²</strong>
                        </span>
                        <span className="text-emerald-400">{a.phaseState.replace(/_/g, ' ')}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </section>

          <section className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3.5 shadow-xl flex-1 flex flex-col">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-violet-400" />
                Target Physics Signature
              </h2>
              <span className="text-[10px] font-mono text-slate-400">
                {selectedAlert ? `${selectedAlert.id} • ${selectedAlert.phaseState}` : 'No target locked'}
              </span>
            </div>

            <div className="flex-1 flex flex-col justify-between gap-3">
              {!selectedAlert ? (
                <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 text-xs font-mono text-slate-400 text-center my-auto">
                  Select a Tip-and-Cue polygon to inspect its dual-band physics signature.
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                    <div className="p-2 rounded-xl bg-slate-950/80 border border-slate-800">
                      <span className="text-[9px] text-slate-400 block">CENTROID (WGS84)</span>
                      <span className="text-slate-200">{selectedAlert.centroid.lat.toFixed(4)}°N</span>
                      <br />
                      <span className="text-slate-200">{selectedAlert.centroid.lon.toFixed(4)}°E</span>
                    </div>
                    <div className="p-2 rounded-xl bg-slate-950/80 border border-slate-800">
                      <span className="text-[9px] text-slate-400 block">PHYSICS DELTAS</span>
                      <span className="text-rose-300">
                        ΔL-HH: {selectedAlert.metrics.meanDLhh >= 0 ? '+' : ''}
                        {selectedAlert.metrics.meanDLhh.toFixed(1)} dB
                      </span>
                      <br />
                      <span className="text-violet-300">
                        ΔS-Vol: {selectedAlert.metrics.meanDSvol >= 0 ? '+' : ''}
                        {selectedAlert.metrics.meanDSvol.toFixed(1)} dB
                      </span>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 mb-1">
                      <span>4-Cycle Temporal Physics</span>
                      <span className="flex items-center gap-2">
                        <span className="text-rose-400">— L-HH</span>
                        <span className="text-violet-400">— S-Vol</span>
                        <span className="text-emerald-400">-- ρ</span>
                      </span>
                    </div>
                    <ProfileSparkline profile={selectedAlert.profile} activeCycle={cycle} />
                  </div>

                  <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800 text-[11px] text-slate-300 leading-relaxed">
                    <strong className="text-cyan-300 font-mono text-[10px] uppercase block mb-0.5">Physical Attribution</strong>
                    {PHYSICAL_ATTRIBUTION[selectedAlert.alertClass]}
                  </div>

                  <button
                    type="button"
                    onClick={() => copySingleTargetGeo(selectedAlert)}
                    className="w-full py-2.5 px-3 rounded-xl text-xs font-bold bg-slate-800 hover:bg-cyan-500 hover:text-slate-950 text-cyan-300 border border-cyan-500/40 transition-all font-mono"
                  >
                    Copy Single-Target Tasking GeoJSON
                  </button>
                </div>
              )}
            </div>
          </section>
        </aside>
        )}
      </main>
      <main
        id="view-panel-realdata"
        role="tabpanel"
        aria-labelledby="view-tab-realdata"
        hidden={view !== 'realdata'}
        className="flex-1 max-w-[1920px] w-full mx-auto p-3 sm:p-4 flex flex-col"
      >
        {realdataMounted && <DiscoveryPanel onToast={showToast} />}
      </main>

      {/* Handoff modal — gated on a live kernel result so the pack can
          never render fallback physics numbers — plus the toast stack */}
      {result && (
        <HandoffModal
          open={handoffOpen}
          onClose={() => setHandoffOpen(false)}
          alerts={result.alerts}
          params={params}
          scenario={scenario}
          cycle={cycle}
          beta={result.beta}
          cueEfficiency={result.cueEfficiency}
          onToast={showToast}
        />
      )}
      <ToastStack toasts={toasts} />
    </div>
  );
}
