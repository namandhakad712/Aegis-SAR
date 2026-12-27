import { useMemo, useState } from 'react';
import { formatArea } from '../lib/format';
import {
  type Telemetry,
  type TelemetryLoadResult,
  type TreemapCell,
  type ConfounderCard,
} from '../lib/telemetry';
import { resolveAssetPath } from '../lib/util';
import type { Manifest, ManifestCase } from '../lib/manifest';
import type { LightboxFrame } from './Lightbox';

export interface SwarmAuditProps {
  telemetryFeed: TelemetryLoadResult | null;
  manifest: Manifest | null;
  onFlyToCase: (c: ManifestCase) => void;
  onOpenLightbox: (lb: { frames: LightboxFrame[]; index: number; caseId: string }) => void;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Bruls squarified layout. */
function squarify(items: { cell: TreemapCell; area: number }[], rect: Rect) {
  const out: { cell: TreemapCell; rect: Rect }[] = [];
  let { x, y, w, h } = rect;
  const total = items.reduce((s, c) => s + c.area, 0);
  if (total <= 0 || w <= 0 || h <= 0) return out;
  let queue = items.map((c) => ({ ...c, area: (c.area / total) * (w * h) }));
  while (queue.length > 0 && w > 0.5 && h > 0.5) {
    const side = Math.min(w, h);
    const row: typeof queue = [];
    let best = Infinity;
    while (queue.length > 0) {
      const cand = queue[0];
      const rowAreas = [...row.map((r) => r.area), cand.area];
      const s = rowAreas.reduce((a, b) => a + b, 0);
      const worst = Math.max(
        ...rowAreas.map((a) => Math.max((side * side * a) / (s * s), (s * s) / (side * side * a))),
      );
      if (row.length === 0 || worst <= best) {
        best = worst;
        row.push(cand);
        queue = queue.slice(1);
      } else break;
    }
    const sum = row.reduce((a, b) => a + b.area, 0);
    const thick = sum / side;
    let off = 0;
    for (const rc of row) {
      const len = rc.area / thick;
      if (w >= h) out.push({ cell: rc.cell, rect: { x, y: y + off, w: thick, h: len } });
      else out.push({ cell: rc.cell, rect: { x: x + off, y, w: len, h: thick } });
      off += len;
    }
    if (w >= h) {
      x += thick;
      w -= thick;
    } else {
      y += thick;
      h -= thick;
    }
  }
  return out;
}

const KIND_COLORS: Record<string, string> = {
  firewall: 'rgba(56, 214, 224, 0.35)',
  stable: 'rgba(124, 139, 160, 0.30)',
  rejected: 'rgba(142, 160, 181, 0.38)',
  verified: 'rgba(74, 222, 128, 0.55)',
};
const KIND_STROKES: Record<string, string> = {
  firewall: '#38d6e0',
  stable: '#7c8ba0',
  rejected: '#8ea0b5',
  verified: '#4ade80',
};

/**
 * v8 VIEW 3 — SWARM & AUDIT. Every metric links to real visual proof:
 * Worker Swarm Matrix, clickable 100%-partition treemap that filters a
 * Visual Proof Strip (verified findings AND skeptic-rejected confounder
 * proof cards), and a clickable audit table (FLY TO LIVE MAP / OPEN EVIDENCE).
 */
export default function SwarmAudit({ telemetryFeed, manifest, onFlyToCase, onOpenLightbox }: SwarmAuditProps) {
  const [bucket, setBucket] = useState<string>('ALL');

  const t: Telemetry | null = telemetryFeed?.status === 'ok' ? telemetryFeed.telemetry : null;
  const cases = manifest?.cases.filter((c) => !c.confounder) ?? [];

  const layout = useMemo(() => {
    if (!t) return [];
    const total = t.totals.scannedM2 || 1;
    return squarify(
      t.treemap.map((cell) => ({ cell, area: Math.max(cell.areaM2, total * 0.0005) })),
      { x: 0, y: 0, w: 1000, h: 420 },
    );
  }, [t]);

  if (!telemetryFeed) {
    return (
      <section className="view-layer" data-testid="swarm-audit" aria-label="Swarm and audit">
        <p className="tele-loading mono">LOADING SWARM AUDIT…</p>
      </section>
    );
  }
  if (!t) {
    return (
      <section className="view-layer" data-testid="swarm-audit" aria-label="Swarm and audit">
        <div className="panel-missing">
          <span>SWARM AUDIT UNAVAILABLE</span>
          <small>{telemetryFeed.error ?? 'FEED NOT PUBLISHED'}</small>
        </div>
      </section>
    );
  }

  const total = t.totals.scannedM2 || 1;
  const proofVerified = bucket === 'ALL' || bucket === 'verified' ? cases : [];
  const proofRejected = bucket === 'ALL' || bucket === 'rejected' ? (t.confounderCards ?? []) : [];

  return (
    <section className="view-layer" data-testid="swarm-audit" aria-label="Swarm and audit">
      <header className="view-head">
        <div>
          <h2 className="view-title">SWARM &amp; AUDIT</h2>
          <p className="view-sub">
            Four parallel finder workers scanned {(total / 1e6).toFixed(0)} km² across multi-season
            6-epoch stacks. Every metric below links to its real visual proof — including the imagery
            the skeptic threw away.
          </p>
        </div>
      </header>

      {/* Worker Swarm Matrix */}
      <div className="tele-panel">
        <h3 className="sec-title">WORKER SWARM MATRIX — 4 PARALLEL FINDERS</h3>
        <div className="table-wrap">
          <table className="data" data-testid="worker-matrix">
            <thead>
              <tr>
                <th>WORKER</th>
                <th>CORRIDORS</th>
                <th>KM² SCANNED</th>
                <th>EPOCHS RENDERED</th>
                <th>CANDIDATES</th>
                <th>TRIED</th>
                <th>SKEPTIC-REJ.</th>
                <th>VERIFIED</th>
                <th>LAST RUN</th>
              </tr>
            </thead>
            <tbody>
              {(t.workers ?? []).map((w) => (
                <tr key={w.id}>
                  <td className="mono">{w.id}</td>
                  <td>{w.aois.length}</td>
                  <td className="mono">{(w.scannedM2 / 1e6).toFixed(0)}</td>
                  <td className="mono">{w.epochsRendered}</td>
                  <td className="mono">{w.candidates}</td>
                  <td className="mono">{w.tried}</td>
                  <td className="mono">{w.skepticRejected}</td>
                  <td className="mono is-ok">{w.verified}</td>
                  <td className="mono">{w.lastRunUtc.slice(0, 16).replace('T', ' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="nc-grid" style={{ marginTop: 14 }}>
          {t.negativeControls.map((nc) => (
            <div className={`nc-card ${nc.verdict === 'PASS' ? 'is-pass' : 'is-fail'}`} key={nc.aoi} data-testid="nc-card">
              <div className="nc-head mono">
                <span>{nc.aoi}</span>
                <span className={`badge ${nc.verdict === 'PASS' ? 'is-pass' : 'is-veto'}`}>{nc.verdict}</span>
              </div>
              <p className="nc-name">{nc.name}</p>
              <div className="gal-meta mono">
                <span>{formatArea(nc.scannedM2)} SCANNED</span>
                <span>ALERTS: {nc.alerts}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Interactive treemap + visual proof strip */}
      <div className="tele-panel">
        <h3 className="sec-title mono" data-testid="treemap-total-header">
          TOTAL SCANNED — {(total / 1e6).toFixed(1)} KM² · CLICK A BUCKET FOR ITS VISUAL PROOF
        </h3>
        <div className="treemap-wrap" data-testid="telemetry-treemap">
          <svg viewBox="0 0 1000 420" role="img" aria-label="Triage treemap, 100% partition">
            {layout.map(({ cell, rect }) => (
              <g key={cell.kind} onClick={() => setBucket(bucket === cell.kind ? 'ALL' : cell.kind)} style={{ cursor: 'pointer' }}>
                <rect
                  x={rect.x + 1.5}
                  y={rect.y + 1.5}
                  width={Math.max(rect.w - 3, 1)}
                  height={Math.max(rect.h - 3, 1)}
                  rx={7}
                  fill={KIND_COLORS[cell.kind] ?? 'rgba(142,160,181,0.3)'}
                  stroke={KIND_STROKES[cell.kind] ?? '#8ea0b5'}
                  strokeWidth={bucket === cell.kind ? 4 : 1.5}
                  data-testid={`tm-cell-${cell.kind}`}
                />
                {rect.w > 110 && rect.h > 42 && (
                  <text x={rect.x + 14} y={rect.y + 27} className="tm-label">
                    {cell.label}
                  </text>
                )}
                {rect.w > 110 && rect.h > 66 && (
                  <text x={rect.x + 14} y={rect.y + 50} className="tm-value mono">
                    {formatArea(cell.areaM2)} · {((cell.areaM2 / total) * 100).toFixed(cell.kind === 'verified' ? 4 : 1)}%
                  </text>
                )}
              </g>
            ))}
          </svg>
        </div>

        {/* Visual Proof Strip — verified thumbs AND rejected-proof cards */}
        <div className="proof-strip" data-testid="proof-strip">
          {proofVerified.map((c) => {
            const thumb = c.epochChips?.find((ch) => ch.opt)?.opt ?? c.audit.panels[1] ?? '';
            return (
              <button
                key={c.case_id}
                className="proof-card"
                data-testid="proof-card-verified"
                onClick={() => onFlyToCase(c)}
              >
                {thumb ? <img src={resolveAssetPath(thumb)} alt={c.case_id} loading="lazy" /> : null}
                <span className="proof-cap mono">VERIFIED · {c.title.slice(0, 42)}</span>
              </button>
            );
          })}
          {proofRejected.map((card: ConfounderCard) => (
            <button
              key={card.caseId}
              className="proof-card is-rejected"
              data-testid="proof-card-rejected"
              title={card.reasons.join('; ')}
              onClick={() => onOpenLightbox({ frames: [], index: 0, caseId: card.caseId })}
            >
              <img src={resolveAssetPath(card.img)} alt={card.caseId} loading="lazy" />
              <span className="proof-cap mono">REJECTED · z={card.zAll.toFixed(1)}</span>
              <span className="proof-why">{card.reasons[0] ?? 'natural confounder'}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Clickable audit table */}
      <div className="tele-panel">
        <h3 className="sec-title">CASE AUDIT LEDGER — EVERY ROW LINKS TO ITS PROOF</h3>
        <div className="table-wrap">
          <table className="data" data-testid="audit-ledger">
            <thead>
              <tr>
                <th>CASE</th>
                <th>CORRIDOR</th>
                <th>AREA</th>
                <th>PEAK Z</th>
                <th>VERDICT</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {cases.map((c) => (
                <tr key={c.case_id}>
                  <td className="mono">{c.case_id}</td>
                  <td>{c.title}</td>
                  <td className="mono">{formatArea(c.area_m2)}</td>
                  <td className="mono">{c.audit.deltas.dHH_db.toFixed(1)} dB</td>
                  <td className="badge is-high">{c.confidence}</td>
                  <td className="row-actions">
                    <button className="btn-dl mono" data-testid={`fly-${c.case_id}`} onClick={() => onFlyToCase(c)}>
                      FLY TO LIVE MAP →
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Execution ledger */}
      <div className="tele-panel">
        <h3 className="sec-title">EXECUTION LEDGER — REAL RUNS, REAL HASHES</h3>
        <div className="table-wrap">
          <table className="data tele-ledger" data-testid="telemetry-ledger">
            <thead>
              <tr>
                <th>RUN ID</th>
                <th>UTC</th>
                <th>AOIS</th>
                <th>RES</th>
                <th>GATES PASS/REJ</th>
                <th>VISION COURT</th>
                <th>SHA-256</th>
                <th>COMMIT</th>
              </tr>
            </thead>
            <tbody>
              {t.ledger.map((r) => (
                <tr key={r.runId + r.utc}>
                  <td className="mono">{r.runId}</td>
                  <td className="mono">{r.utc}</td>
                  <td>{r.aois.join(', ')}</td>
                  <td className="mono">{r.resolutionM} m</td>
                  <td className="mono">
                    {r.gates.passed}/{r.gates.rejected}
                  </td>
                  <td className="mono">
                    P{r.vision.prosecutor} · S{r.vision.skeptic} · ✓{r.vision.verified}
                  </td>
                  <td className="mono">{r.sha256 ? `${r.sha256.slice(0, 16)}…` : '—'}</td>
                  <td className="mono">{r.commit ? r.commit.slice(0, 8) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
