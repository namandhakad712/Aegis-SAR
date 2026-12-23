'use client';

/**
 * Run History — persisted detection runs table with server-verified replay
 * (determinism proof), per-run export downloads, load-into-workstation,
 * scenario/cycle filtering, sortable columns, and full-history CSV export.
 * Fetches GET /api/runs with the shared filter/sort contract.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { RunDetailDTO } from '@/lib/runs/transport';
import { CYCLES } from '@/lib/physics/types';
import { SCENARIOS } from '@/lib/physics';
import { buildWorkstationUrl, type WorkstationState } from '@/lib/permalink';

type SortField = 'createdAt' | 'beta' | 'alertCount' | 'cueEfficiency';

const SORT_FIELDS: { id: SortField; label: string }[] = [
  { id: 'createdAt', label: 'Saved' },
  { id: 'beta', label: 'β' },
  { id: 'alertCount', label: 'Cues' },
  { id: 'cueEfficiency', label: 'Eff%' },
];

export default function RunsClient() {
  const [runs, setRuns] = useState<RunDetailDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [replayed, setReplayed] = useState<{
    id: string;
    verified: boolean;
    mismatches: string[];
    detail: RunDetailDTO;
  } | null>(null);
  const [replayError, setReplayError] = useState<string | null>(null);

  // filters + sort (server-side via /api/runs query contract)
  const [scenario, setScenario] = useState('');
  const [cycle, setCycle] = useState('');
  const [sort, setSort] = useState<SortField>('createdAt');
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');

  const load = useCallback(async () => {
    setError(null);
    try {
      const q = new URLSearchParams({ limit: '100' });
      if (scenario) q.set('scenario', scenario);
      if (cycle !== '') q.set('cycle', cycle);
      q.set('sort', sort);
      q.set('order', order);
      const res = await fetch(`/api/runs?${q.toString()}`);
      if (!res.ok) throw new Error(`API ${res.status}`);
      const data = (await res.json()) as { runs: RunDetailDTO[] };
      setRuns(data.runs);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load runs');
      setRuns([]);
    }
  }, [scenario, cycle, sort, order]);

  useEffect(() => {
    void load();
  }, [load]);

  const deleteRun = useCallback(
    async (id: string) => {
      setBusy(id);
      setError(null);
      try {
        const res = await fetch(`/api/runs/${id}`, { method: 'DELETE' });
        if (!res.ok && res.status !== 401) throw new Error(`API ${res.status}`);
        if (res.status === 401) {
          setError('Delete requires the admin token (x-admin-token) on this server.');
        }
        await load();
      } catch {
        setError('Delete failed — check the database connection and try again.');
      } finally {
        setBusy(null);
      }
    },
    [load]
  );

  const replayRun = useCallback(async (id: string) => {
    setBusy(id);
    setReplayed(null);
    setReplayError(null);
    try {
      const res = await fetch(`/api/runs/${id}/replay`, { method: 'POST' });
      if (!res.ok) throw new Error(`API ${res.status}`);
      const data = (await res.json()) as {
        run: RunDetailDTO;
        verified: boolean;
        mismatches: string[];
      };
      // Server-side field-by-field verification; fails closed — an absent
      // verdict is a failure, never a pass.
      setReplayed({
        id,
        verified: data.verified === true,
        mismatches: data.mismatches ?? ['verification unavailable'],
        detail: data.run,
      });
    } catch {
      setReplayError(`Replay of ${id.slice(0, 12)}… failed — the kernel or API may be unreachable.`);
    } finally {
      setBusy(null);
    }
  }, []);

  const toggleSort = useCallback(
    (field: SortField) => {
      if (sort === field) {
        setOrder((o) => (o === 'desc' ? 'asc' : 'desc'));
      } else {
        setSort(field);
        setOrder('desc');
      }
    },
    [sort]
  );

  const csvQuery = (() => {
    const p = new URLSearchParams();
    if (scenario) p.set('scenario', scenario);
    if (cycle !== '') p.set('cycle', cycle);
    return p.toString() ? `?${p.toString()}` : '';
  })();

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-30 bg-slate-950/90 backdrop-blur-md border-b border-slate-800/90 px-3 sm:px-5 py-2.5">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500/20 to-emerald-500/20 border border-cyan-500/40 flex items-center justify-center shrink-0">
              <svg className="w-5 h-5 text-cyan-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M12 8v4l3 3M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" strokeLinecap="round" />
              </svg>
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-bold text-white">
                Run History <span className="text-cyan-400 font-mono text-xs">// Persisted Detection Runs</span>
              </h1>
              <p className="text-[11px] font-mono text-slate-400">
                Every saved run is reproducible: the kernel is deterministic end-to-end
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={`/api/runs/export${csvQuery}`}
              className="px-3 py-2 rounded-xl text-xs font-mono font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 transition-colors"
              title="Download the full run history as CSV"
            >
              Export CSV
            </a>
            <button
              type="button"
              onClick={() => void load()}
              className="px-3 py-2 rounded-xl text-xs font-mono font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition-colors"
            >
              Refresh
            </button>
            <Link
              href="/"
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-slate-950 transition-all"
            >
              ← Workstation
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-[1600px] mx-auto p-3 sm:p-4">
        {replayed && (
          <div
            role="status"
            className={`mb-3 px-4 py-3 rounded-xl border text-xs font-mono ${
              replayed.verified
                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200'
                : 'bg-amber-950/60 border-amber-500/40 text-amber-200'
            }`}
          >
            {replayed.verified
              ? `Replay of ${replayed.id.slice(0, 12)}… matches the persisted record field-by-field — determinism verified (${replayed.detail.alertCount} alerts, β=${replayed.detail.beta.toFixed(2)}, eff=${replayed.detail.cueEfficiency.toFixed(2)}%).`
              : `Replay of ${replayed.id.slice(0, 12)}… DIVERGED: ${replayed.mismatches.join(', ')}. Inspect the stored configuration.`}
          </div>
        )}

        {replayError && (
          <div role="alert" className="mb-3 px-4 py-3 rounded-xl border border-rose-500/40 bg-rose-950/60 text-rose-200 text-xs font-mono">
            {replayError}
          </div>
        )}

        {error && (
          <div role="alert" className="mb-3 px-4 py-3 rounded-xl border border-rose-500/40 bg-rose-950/60 text-rose-200 text-xs font-mono">
            {error} — make sure the database is pushed and seeded (npm run db:push &&amp; npm run db:seed).
          </div>
        )}

        {/* Filter bar */}
        <div className="mb-3 flex flex-wrap items-end gap-2.5 bg-slate-900/60 border border-slate-800 rounded-2xl p-3">
          <label className="flex flex-col gap-1 text-[10px] font-mono uppercase tracking-wider text-slate-400">
            Scenario
            <select
              value={scenario}
              onChange={(e) => setScenario(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-200 min-w-[180px]"
            >
              <option value="">All scenarios</option>
              {SCENARIOS.map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[10px] font-mono uppercase tracking-wider text-slate-400">
            Cycle
            <select
              value={cycle}
              onChange={(e) => setCycle(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-200"
            >
              <option value="">All</option>
              {CYCLES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code}
                </option>
              ))}
            </select>
          </label>
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => {
              setScenario('');
              setCycle('');
              setSort('createdAt');
              setOrder('desc');
            }}
            className="px-2.5 py-1.5 rounded-lg border border-slate-800 bg-slate-950 text-[10px] font-mono text-slate-400 hover:text-white transition-colors"
          >
            Clear filters
          </button>
        </div>

        <div className="border border-slate-800 rounded-2xl overflow-hidden bg-slate-900/60">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <caption className="sr-only">Persisted AEGIS-SAR detection runs</caption>
              <thead className="bg-slate-950/90 text-slate-400 uppercase tracking-wider text-[10px]">
                <tr>
                  {SORT_FIELDS.map(({ id, label }) => (
                    <th key={id} scope="col" className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => toggleSort(id)}
                        aria-label={`Sort by ${label}`}
                        className={`uppercase tracking-wider hover:text-cyan-300 transition-colors ${
                          sort === id ? 'text-cyan-300' : ''
                        }`}
                      >
                        {label}
                        {sort === id ? (order === 'desc' ? ' ↓' : ' ↑') : ''}
                      </button>
                    </th>
                  ))}
                  <th scope="col" className="px-3 py-2.5">Scenario</th>
                  <th scope="col" className="px-3 py-2.5 hidden md:table-cell">Cycle</th>
                  <th scope="col" className="px-3 py-2.5 hidden lg:table-cell">Gates</th>
                  <th scope="col" className="px-3 py-2.5 hidden lg:table-cell">Stress</th>
                  <th scope="col" className="px-3 py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody>
                {runs === null ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-400" role="status">
                      Loading persisted runs…
                    </td>
                  </tr>
                ) : error && runs.length === 0 ? (
                  null
                ) : runs.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                      No saved runs yet — evaluate a scenario in the workstation and press Save Run.
                    </td>
                  </tr>
                ) : (
                  runs.map((r) => {
                    const gateStr = (['g1', 'g2', 'g3', 'g4', 'g5'] as const)
                      .map((g) => (r.gates[g] ? g.toUpperCase() : `-${g}`))
                      .join(' ');
                    const stressStr =
                      [
                        r.stress.monsoonRain ? 'MONSOON' : null,
                        r.stress.deadStripe ? 'STRIPE' : null,
                      ]
                        .filter(Boolean)
                        .join('+') || 'clean';
                    const wsUrl = buildWorkstationUrl({
                      scenarioSlug: r.scenarioSlug,
                      cycle: r.cycle,
                      layer: 'FUSED_ISR',
                      gates: r.gates,
                      thresholds: r.thresholds,
                      stress: r.stress,
                    } satisfies WorkstationState);
                    return (
                      <tr key={r.savedRunId} className="border-t border-slate-800/70 hover:bg-slate-900/80 transition-colors">
                        <td className="px-3 py-2 text-slate-400">
                          {r.createdAt ? new Date(r.createdAt).toLocaleString() : '—'}
                        </td>
                        <td className="px-3 py-2 text-cyan-300">{r.beta.toFixed(2)}</td>
                        <td className="px-3 py-2 text-rose-300">{r.alertCount}</td>
                        <td className="px-3 py-2 text-emerald-400">{r.cueEfficiency.toFixed(2)}</td>
                        <td className="px-3 py-2 text-slate-200">{r.scenarioName}</td>
                        <td className="px-3 py-2 text-emerald-300 hidden md:table-cell">
                          {CYCLES[r.cycle]?.code ?? r.cycle}
                        </td>
                        <td className="px-3 py-2 text-slate-400 hidden lg:table-cell">{gateStr}</td>
                        <td className="px-3 py-2 text-amber-300 hidden lg:table-cell">{stressStr}</td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              disabled={busy === r.savedRunId}
                              onClick={() => void replayRun(r.savedRunId!)}
                              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] text-slate-200 transition-colors disabled:opacity-40"
                            >
                              Replay
                            </button>
                            <Link
                              href={wsUrl}
                              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-cyan-500 hover:text-slate-950 border border-cyan-500/30 text-[10px] text-cyan-300 transition-colors"
                              title="Restore this run's full configuration in the workstation"
                            >
                              Load
                            </Link>
                            {(['spec', 'geojson', 'config'] as const).map((a) => (
                              <a
                                key={a}
                                href={`/api/runs/${r.savedRunId}/export/${a}`}
                                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-cyan-500 hover:text-slate-950 border border-cyan-500/30 text-[10px] text-cyan-300 transition-colors"
                              >
                                {a}
                              </a>
                            ))}
                            <button
                              type="button"
                              disabled={busy === r.savedRunId}
                              onClick={() => void deleteRun(r.savedRunId!)}
                              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-rose-500/80 border border-slate-700 hover:border-rose-500/50 text-[10px] text-slate-400 hover:text-white transition-colors disabled:opacity-40"
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {runs && runs.length > 0 && (
          <p className="mt-3 text-[11px] font-mono text-slate-400">
            {runs.length} persisted run{runs.length === 1 ? '' : 's'} (max 200 per query) · exports
            re-execute the stored configuration through the canonical kernel · deletes cascade to
            the alert records · “Load” restores the run&apos;s exact gates/thresholds/stress via
            permalink
          </p>
        )}
      </main>
    </div>
  );
}
