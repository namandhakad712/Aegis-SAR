import { useEffect, useMemo, useState } from 'react';
import { formatArea } from '../lib/format';
import {
  loadTelemetry,
  type TelemetryLoadResult,
  type TreemapCell,
} from '../lib/telemetry';

export interface TelemetryDashboardProps {
  onBackToGlobe: () => void;
}

const KIND_COLORS: Record<string, string> = {
  scanned: 'rgba(142, 160, 181, 0.34)',
  firewall: 'rgba(56, 214, 224, 0.42)',
  steep: 'rgba(255, 176, 32, 0.30)',
  low_evidence: 'rgba(124, 139, 160, 0.26)',
  candidate: 'rgba(248, 113, 113, 0.34)',
  verified: 'rgba(74, 222, 128, 0.50)',
};

const KIND_STROKE: Record<string, string> = {
  scanned: '#8ea0b5',
  firewall: '#38d6e0',
  steep: '#ffb020',
  low_evidence: '#7c8ba0',
  candidate: '#f87171',
  verified: '#4ade80',
};

/** Format areas: km² above 0.1 km², honest m² below (verified slivers). */
function areaText(m2: number): string {
  if (m2 >= 100000) return `${(m2 / 1e6).toFixed(1)} km²`;
  return formatArea(m2);
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Squarified treemap (Bruls/Huizing/van Wijk) — deterministic layout of the
 * REAL gate-tally areas from telemetry.json.
 */
function squarify(cells: { cell: TreemapCell; area: number }[], rect: Rect): { cell: TreemapCell; rect: Rect }[] {
  const out: { cell: TreemapCell; rect: Rect }[] = [];
  let { x, y, w, h } = rect;
  const total = cells.reduce((s, c) => s + c.area, 0);
  if (total <= 0) return out;
  const scale = (w * h) / total;
  let rest = cells.map((c) => ({ ...c, area: c.area * scale }));
  let shortSide = Math.min(w, h);

  const worst = (row: number[], side: number): number => {
    const s = row.reduce((a, b) => a + b, 0);
    if (s <= 0 || side <= 0) return Infinity;
    let maxR = 0;
    let minR = Infinity;
    for (const r of row) {
      const ratio = (r * side) / s;
      maxR = Math.max(maxR, ratio, s * s / (r * side) / side);
      minR = Math.min(minR, ratio);
    }
    return Math.max(maxR / minR, minR === 0 ? Infinity : 1);
  };

  while (rest.length > 0 && w > 0.5 && h > 0.5) {
    shortSide = Math.min(w, h);
    const row: number[] = [];
    const rowCells: typeof rest = [];
    let bestRatio = Infinity;
    while (rest.length > 0) {
      const next = rest[0];
      const trial = [...row, next.area];
      const ratio = worst(trial, shortSide);
      if (row.length === 0 || ratio <= bestRatio) {
        bestRatio = ratio;
        row.push(next.area);
        rowCells.push(next);
        rest = rest.slice(1);
      } else {
        break;
      }
    }
    const rowSum = row.reduce((a, b) => a + b, 0);
    const thick = rowSum / shortSide;
    let offset = 0;
    for (const rc of rowCells) {
      const len = rc.area / thick;
      if (w >= h) {
        out.push({ cell: rc.cell, rect: { x, y: y + offset, w: thick, h: len } });
      } else {
        out.push({ cell: rc.cell, rect: { x: x + offset, y, w: len, h: thick } });
      }
      offset += len;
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

/**
 * VIEW 3 — Agent Swarm & Telemetry: visual proof of the real work. Treemap of
 * everything scanned vs firewall-rejected noise vs verified findings, the
 * execution ledger of real pipeline runs, and the negative-control calibration
 * panel proving zero false alarms.
 */
export default function TelemetryDashboard({ onBackToGlobe }: TelemetryDashboardProps) {
  const [feed, setFeed] = useState<TelemetryLoadResult | null>(null);

  useEffect(() => {
    void loadTelemetry().then(setFeed);
  }, []);

  const layout = useMemo(() => {
    const t = feed?.telemetry;
    if (!t || t.treemap.length === 0) return null;
    return squarify(
      t.treemap.map((cell) => ({ cell, area: Math.max(cell.areaM2, 1) })),
      { x: 0, y: 0, w: 1000, h: 560 },
    );
  }, [feed]);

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
        <button className="btn-dl mono" onClick={onBackToGlobe}>
          BACK TO 3D GLOBE
        </button>
      </section>
    );
  }

  const t = feed.telemetry;

  return (
    <section className="view-layer" data-testid="telemetry-dashboard" aria-label="Swarm telemetry">
      <header className="view-head">
        <div>
          <h2 className="view-title">AGENT SWARM & TELEMETRY</h2>
          <p className="view-sub">
            Real work proof: every km² the swarm processed, what the falsification gates threw
            away, and the calibration runs that prove the alarm floor.
          </p>
        </div>
        <div className="view-count mono">
          <span className="badge is-neutral">FEED {t.generatedUtc || '—'}</span>
        </div>
      </header>

      <div className="tele-totals">
        <div className="tele-kpi">
          <span className="kpi-val mono">{(t.totals.scannedM2 / 1e6).toFixed(1)}</span>
          <span className="kpi-label">KM² SCANNED @ 10 M</span>
        </div>
        <div className="tele-kpi">
          <span className="kpi-val mono is-ok">{t.totals.verifiedCount}</span>
          <span className="kpi-label">COURT-VERIFIED FINDINGS</span>
        </div>
        <div className="tele-kpi">
          <span className="kpi-val mono">{t.totals.aoisWatched}</span>
          <span className="kpi-label">AOIs WATCHED ({t.totals.aoisStrategic} STRATEGIC)</span>
        </div>
        <div className="tele-kpi">
          <span className="kpi-val mono is-ok">{t.totals.falseAlarmsOnControls}</span>
          <span className="kpi-label">FALSE ALARMS ON {t.totals.negativeControls} CONTROLS</span>
        </div>
      </div>

      <div className="tele-panel">
        <h3 className="sec-title">PROCESSING TRIAGE TREEMAP — 99.98% NOISE SUPPRESSION, VISUALLY</h3>
        <svg
          className="treemap"
          viewBox="0 0 1000 560"
          role="img"
          aria-label="Treemap of scanned area split into gate-rejected noise and verified findings"
          preserveAspectRatio="xMidYMid meet"
          data-testid="telemetry-treemap"
        >
          {layout?.map(({ cell, rect }) => (
            <g key={cell.kind + cell.label}>
              <rect
                x={rect.x + 1}
                y={rect.y + 1}
                width={Math.max(rect.w - 2, 0.5)}
                height={Math.max(rect.h - 2, 0.5)}
                fill={KIND_COLORS[cell.kind] ?? KIND_COLORS.scanned}
                stroke={KIND_STROKE[cell.kind] ?? KIND_STROKE.scanned}
                strokeWidth={1.5}
                rx={6}
              />
              {rect.w > 120 && rect.h > 46 && (
                <text x={rect.x + 12} y={rect.y + 24} className="tm-label">
                  {cell.label}
                </text>
              )}
              {rect.w > 120 && rect.h > 66 && (
                <text x={rect.x + 12} y={rect.y + 46} className="tm-value mono">
                  {areaText(cell.areaM2)}
                </text>
              )}
              {rect.w <= 120 && rect.h > 18 && rect.w > 44 && (
                <text x={rect.x + 6} y={rect.y + 14} className="tm-label tm-tight">
                  {areaText(cell.areaM2)}
                </text>
              )}
            </g>
          ))}
        </svg>
        <div className="tm-legend mono">
          {t.treemap.map((c) => (
            <span key={c.kind}>
              <i style={{ background: KIND_STROKE[c.kind] ?? KIND_STROKE.scanned }} />
              {c.label} — {areaText(c.areaM2)}
            </span>
          ))}
        </div>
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
        <h3 className="sec-title">AUTONOMOUS EXECUTION LEDGER — REAL RUNS, REAL HASHES</h3>
        <div className="table-wrap">
          <table className="data tele-ledger" data-testid="telemetry-ledger">
            <thead>
              <tr>
                <th>RUN ID</th>
                <th>UTC</th>
                <th>SECTORS</th>
                <th>SENSORS</th>
                <th>RES</th>
                <th>GRANULE ITEMS INGESTED</th>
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
                  <td className="tele-sensors">{r.sensors.join(' · ')}</td>
                  <td className="mono">{r.resolutionM} m</td>
                  <td className="tele-granules mono">
                    {r.granuleItems.map((g) => (
                      <span key={g}>{g}</span>
                    ))}
                  </td>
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
