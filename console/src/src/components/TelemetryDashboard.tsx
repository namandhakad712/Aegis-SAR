import { useEffect, useState } from 'react';
import { formatArea } from '../lib/format';
import {
  loadTelemetry,
  type Telemetry,
  type TelemetryLoadResult,
  type TreemapCell,
} from '../lib/telemetry';

export interface TelemetryDashboardProps {
  onBackToMap: () => void;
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

const KIND_ORDER = ['firewall', 'rejected', 'stable', 'verified'] as const;

const KIND_TITLES: Record<string, string> = {
  firewall: 'FIREWALL: WATER / SALT / SNOW / CROP',
  rejected: 'SKEPTIC-REJECTED NATURAL CONFOUNDERS',
  stable: 'UNCHANGED STABLE TERRAIN',
  verified: 'VERIFIED STRATEGIC FINDINGS',
};

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Bruls squarified layout over an explicit rectangle. */
function squarify(items: { cell: TreemapCell; area: number }[], rect: Rect) {
  const out: { cell: TreemapCell; rect: Rect }[] = [];
  let { x, y, w, h } = rect;
  const total = items.reduce((s, c) => s + c.area, 0);
  if (total <= 0 || w <= 0 || h <= 0) return out;
  const rest = items.map((c) => ({ ...c, area: (c.area / total) * (w * h) }));
  let queue = rest;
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

function areaText(m2: number): string {
  if (m2 >= 100000) return `${(m2 / 1e6).toFixed(1)} km²`;
  return formatArea(m2);
}

export default function TelemetryDashboard({ onBackToMap }: TelemetryDashboardProps) {
  const [feed, setFeed] = useState<TelemetryLoadResult | null>(null);
  const [hover, setHover] = useState<{ cell: TreemapCell } | null>(null);

  useEffect(() => {
    void loadTelemetry().then(setFeed);
  }, []);

  if (!feed) {
    return (
      <section className="view-layer" data-testid="telemetry-dashboard" aria-label="Swarm telemetry">
        <p className="tele-loading mono">LOADING TELEMETRY…</p>
      </section>
    );
  }
  if (feed.status !== 'ok' || !feed.telemetry) {
    return (
      <section className="view-layer" data-testid="telemetry-dashboard" aria-label="Swarm telemetry">
        <div className="panel-missing">
          <span>TELEMETRY UNAVAILABLE</span>
          <small>{feed.error ?? 'FEED NOT PUBLISHED'}</small>
        </div>
        <button className="btn-dl mono" onClick={onBackToMap}>
          BACK TO MAP
        </button>
      </section>
    );
  }

  const t: Telemetry = feed.telemetry;
  const total = t.totals.scannedM2 || 1;
  const buckets = new Map<string, number>();
  for (const c of t.treemap) {
    const k = c.kind === 'low_evidence' || c.kind === 'steep' ? 'stable' : c.kind;
    buckets.set(k, (buckets.get(k) ?? 0) + c.areaM2);
  }
  if (!buckets.has('rejected')) buckets.set('rejected', 0);
  if (!buckets.has('verified')) buckets.set('verified', 0);

  const cells: TreemapCell[] = KIND_ORDER.filter((k) => (buckets.get(k) ?? 0) > 0 || k === 'verified').map((k) => ({
    label: KIND_TITLES[k],
    areaM2: buckets.get(k) ?? 0,
    kind: k,
  }));
  const layout = squarify(
    cells.map((cell) => ({ cell, area: Math.max(cell.areaM2, total * 0.0005) })),
    { x: 0, y: 0, w: 1000, h: 540 },
  );

  return (
    <section className="view-layer" data-testid="telemetry-dashboard" aria-label="Swarm telemetry">
      <header className="view-head">
        <div>
          <h2 className="view-title">SWARM TELEMETRY</h2>
          <p className="view-sub">
            The swarm processed {(total / 1e6).toFixed(0)} km² at native 10 m. The treemap below partitions
            100% of that area into what the falsification gates threw away versus the{' '}
            {t.totals.verifiedCount} findings that survived the courtroom.
          </p>
        </div>
      </header>

      <div className="tele-totals">
        <div className="tele-kpi">
          <span className="kpi-val mono">{(t.totals.scannedM2 / 1e6).toFixed(0)}</span>
          <span className="kpi-label">KM² SCANNED @ 10 M</span>
        </div>
        <div className="tele-kpi">
          <span className="kpi-val mono is-ok">{t.totals.verifiedCount}</span>
          <span className="kpi-label">COURT-VERIFIED FINDINGS</span>
        </div>
        <div className="tele-kpi">
          <span className="kpi-val mono">{t.totals.aoisWatched}</span>
          <span className="kpi-label">AOIs WATCHED</span>
        </div>
        <div className="tele-kpi">
          <span className="kpi-val mono is-ok">{t.totals.falseAlarmsOnControls}</span>
          <span className="kpi-label">FALSE ALARMS ON CONTROLS</span>
        </div>
      </div>

      <div className="tele-panel">
        {/* TOTAL is the container header — never a sibling rectangle */}
        <h3 className="sec-title mono" data-testid="treemap-total-header">
          TOTAL SCANNED — {(total / 1e6).toFixed(1)} km² · 100% PARTITION
        </h3>
        <div className="treemap-wrap" data-testid="telemetry-treemap">
          <svg viewBox="0 0 1000 540" role="img" aria-label="Triage treemap: 100% of scanned area partitioned by gate outcome">
            {layout.map(({ cell, rect }) => (
              <g
                key={cell.kind}
                onMouseEnter={() => setHover({ cell })}
                onMouseLeave={() => setHover(null)}
              >
                <rect
                  x={rect.x + 1.5}
                  y={rect.y + 1.5}
                  width={Math.max(rect.w - 3, 1)}
                  height={Math.max(rect.h - 3, 1)}
                  rx={7}
                  fill={KIND_COLORS[cell.kind] ?? 'rgba(142,160,181,0.3)'}
                  stroke={KIND_STROKES[cell.kind] ?? '#8ea0b5'}
                  strokeWidth={cell.kind === 'verified' ? 3 : 1.5}
                  data-testid={`tm-cell-${cell.kind}`}
                />
                {rect.w > 110 && rect.h > 42 && (
                  <text x={rect.x + 14} y={rect.y + 27} className="tm-label">
                    {cell.label}
                  </text>
                )}
                {rect.w > 110 && rect.h > 66 && (
                  <text x={rect.x + 14} y={rect.y + 50} className="tm-value mono">
                    {areaText(cell.areaM2)} · {((cell.areaM2 / total) * 100).toFixed(cell.kind === 'verified' ? 4 : 1)}%
                  </text>
                )}
              </g>
            ))}
          </svg>
          {hover && (
            <div className="tm-tooltip mono" data-testid="tm-tooltip">
              <b>{hover.cell.label}</b>
              <span>{areaText(hover.cell.areaM2)}</span>
              <span>{((hover.cell.areaM2 / total) * 100).toFixed(4)}% OF TOTAL</span>
            </div>
          )}
        </div>
        <div className="tm-legend mono">
          {KIND_ORDER.map((k) => (
            <span key={k}>
              <i style={{ background: KIND_STROKES[k] }} />
              {KIND_TITLES[k]} — {areaText(buckets.get(k) ?? 0)}
            </span>
          ))}
        </div>
      </div>

      <div className="tele-panel verified-callout" data-testid="verified-callout">
        <h3 className="sec-title">VERIFIED FINDINGS — LOG-SCALED CALLOUT</h3>
        <p className="view-sub">
          Verified findings cover {areaText(buckets.get('verified') ?? 0)} — a share too small for a linear
          treemap to display ({(((buckets.get('verified') ?? 0) / total) * 100).toFixed(4)}% of the scan), hence
          this dedicated callout. Every square meter is courtroom-verified, with prosecutor and skeptic
          quotes in the Evidence Gallery.
        </p>
      </div>

      <div className="tele-panel">
        <h3 className="sec-title">NEGATIVE-CONTROL CALIBRATION — THE ALARM FLOOR</h3>
        <div className="nc-grid">
          {t.negativeControls.map((nc) => (
            <div className={`nc-card ${nc.verdict === 'PASS' ? 'is-pass' : 'is-fail'}`} key={nc.aoi} data-testid="nc-card">
              <div className="nc-head mono">
                <span>{nc.aoi}</span>
                <span className={`badge ${nc.verdict === 'PASS' ? 'is-pass' : 'is-veto'}`}>{nc.verdict}</span>
              </div>
              <p className="nc-name">{nc.name}</p>
              <div className="gal-meta mono">
                <span>{areaText(nc.scannedM2)} SCANNED</span>
                <span>ALERTS: {nc.alerts}</span>
                <span>
                  {nc.epochs[0] ?? '—'} → {nc.epochs[1] ?? '—'}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="tele-panel">
        <h3 className="sec-title">EXECUTION LEDGER — REAL RUNS, REAL HASHES</h3>
        <div className="table-wrap">
          <table className="data tele-ledger" data-testid="telemetry-ledger">
            <thead>
              <tr>
                <th>RUN ID</th>
                <th>UTC</th>
                <th>SECTORS</th>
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
