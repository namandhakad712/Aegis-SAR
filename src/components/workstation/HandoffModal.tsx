'use client';

/**
 * AI Agent Handoff Pack modal — production upgrade of the prototype's
 * export dialog. Artifacts are generated live in-browser from the same
 * kernel that runs on the server (isomorphic parity), with Copy /
 * Download actions and metadata per tab.
 *
 * Accessibility: role="dialog" + aria-modal, Tab focus trap with focus
 * restore on close, Esc dismiss; artifacts rebuild on every open so
 * generated_utc and the reference cycle are always current.
 */

import { useEffect, useRef, useState } from 'react';
import {
  buildGeoJSON,
  buildMasterAgentSpec,
  buildPipelineConfig,
} from '@/lib/export';
import { CYCLES, type Alert, type EngineParams, type ScenarioConfig } from '@/lib/physics/types';
import { copyTextSafe, downloadFile } from './Toast';

export type ExportTab = 'spec' | 'geojson' | 'config';

interface HandoffModalProps {
  open: boolean;
  onClose: () => void;
  alerts: Alert[];
  params: EngineParams;
  scenario: ScenarioConfig;
  cycle: number;
  beta: number;
  cueEfficiency: number;
  onToast: (msg: string, tone?: 'cyan' | 'emerald' | 'amber' | 'rose') => void;
}

export default function HandoffModal({
  open,
  onClose,
  alerts,
  params,
  scenario,
  cycle,
  beta,
  cueEfficiency,
  onToast,
}: HandoffModalProps) {
  const [tab, setTab] = useState<ExportTab>('spec');
  const [artifacts, setArtifacts] = useState<{ spec: string; geojson: string; config: string } | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const lastActiveRef = useRef<HTMLElement | null>(null);

  // Rebuild ALL artifacts whenever inputs change or the modal opens —
  // keeps generated_utc and the AGENT_SPEC reference cycle current instead
  // of freezing them from the first render.
  useEffect(() => {
    if (!open) return;
    const spec = buildMasterAgentSpec(params, scenario, {
      activeCycleDate: CYCLES[cycle]?.date,
    });
    const geojson = JSON.stringify(
      buildGeoJSON(alerts, scenario, { cycle, beta, cueEfficiency }),
      null,
      2
    );
    const config = JSON.stringify(buildPipelineConfig(params), null, 2);
    setArtifacts({ spec, geojson, config });
  }, [open, alerts, params, scenario, cycle, beta, cueEfficiency]);

  // Dialog semantics: focus into the panel, trap Tab, restore focus on close.
  useEffect(() => {
    if (!open) return;
    lastActiveRef.current = document.activeElement as HTMLElement | null;
    // Focus may run before the artifact-build effect commits the content;
    // [data-autofocus] lives on the shell so it exists immediately.
    requestAnimationFrame(() => {
      dialogRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const focusables = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button, [href], input, [tabindex]:not([tabindex="-1"])'
      );
      if (!focusables || focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      lastActiveRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  const activeText = artifacts?.[tab] ?? '';
  const meta =
    tab === 'spec'
      ? 'AGENT_SPEC.md • Paste directly as system/task prompt to your coding agent'
      : tab === 'geojson'
        ? `tip_and_cue.geojson • ${alerts.length} ranked Tip-and-Cue polygons`
        : 'pipeline_config.json • Live thresholds & HDF5 data contract';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-3 sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="handoff-title"
        className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-3.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-cyan-500/25 to-emerald-500/25 border border-cyan-500/40 flex items-center justify-center">
              <svg className="w-4 h-4 text-cyan-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M16 18l6-6-6-6M8 6l-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <div>
              <h2 id="handoff-title" className="text-sm font-bold text-white">AI Agent Handoff Pack</h2>
              <p className="text-[10px] font-mono text-slate-400">
                Machine-executable build contract · engine parity client/server
              </p>
            </div>
          </div>
          <button
            type="button"
            data-autofocus
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors"
            aria-label="Close handoff pack"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Handoff artifact selection"
          className="px-5 pt-3 bg-slate-900 border-b border-slate-800 flex flex-wrap gap-2"
        >
          {(
            [
              ['spec', 'AGENT_SPEC.md'],
              ['geojson', 'tip_and_cue.geojson'],
              ['config', 'pipeline_config.json'],
            ] as [ExportTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`px-3.5 py-2 text-xs font-semibold rounded-t-xl border-b-2 transition-colors ${
                tab === id
                  ? 'border-cyan-400 text-cyan-300 bg-slate-950/60'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div
          role="tabpanel"
          aria-label={meta}
          className="p-4 flex-1 overflow-y-auto bg-slate-950"
        >
          {artifacts ? (
            <pre className="text-xs font-mono text-slate-200 whitespace-pre-wrap break-words leading-relaxed bg-slate-900/90 border border-slate-800 rounded-xl p-4">
              {activeText}
            </pre>
          ) : (
            <div className="text-xs font-mono text-slate-400 text-center py-16" role="status">
              Generating handoff artifacts…
            </div>
          )}
        </div>

        <div className="px-5 py-3 bg-slate-900 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-mono text-slate-400">{meta}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!artifacts}
              onClick={async () => {
                if (!artifacts) return;
                const ok = await copyTextSafe(activeText);
                onToast(
                  ok ? 'Copied AI Agent Handoff payload to clipboard!' : 'Clipboard blocked by browser.',
                  ok ? 'cyan' : 'rose'
                );
              }}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors flex items-center gap-1.5"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <rect x="9" y="9" width="13" height="13" rx="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
              Copy to Clipboard
            </button>
            <button
              type="button"
              disabled={!artifacts}
              onClick={() => {
                if (!artifacts) return;
                if (tab === 'spec') downloadFile('AGENT_SPEC.md', activeText, 'text/markdown');
                else if (tab === 'geojson') downloadFile('tip_and_cue.geojson', activeText, 'application/geo+json');
                else downloadFile('pipeline_config.json', activeText, 'application/json');
                onToast('Handoff artifact downloaded.', 'emerald');
              }}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 transition-colors flex items-center gap-1.5"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Download File
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
