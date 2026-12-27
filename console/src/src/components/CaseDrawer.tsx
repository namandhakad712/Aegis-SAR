import { useEffect, useRef, useState } from 'react';
import { caseGeoJSON, gatesList, type ManifestCase } from '../lib/manifest';
import { coordText, formatArea, formatUtc, formatUtcDate } from '../lib/format';
import { PanelMedia, SwipeCompare } from './SwipeCompare';
import type { LightboxImage } from './Lightbox';

export interface CaseDrawerProps {
  caseFile: ManifestCase | null;
  sectorName: string | null;
  onClose: () => void;
  onOpenLightbox: (lb: { images: LightboxImage[]; index: number }) => void;
}

type TabId = 'brief' | 'evidence' | 'physics';

const TABS: { id: TabId; label: string; testId: string }[] = [
  { id: 'brief', label: 'EXECUTIVE BRIEF', testId: 'drawer-tab-brief' },
  { id: 'evidence', label: 'EVIDENCE', testId: 'drawer-tab-evidence' },
  { id: 'physics', label: 'PHYSICS & PROVENANCE', testId: 'drawer-tab-physics' },
];

const AUX_LABELS = ['OPTICAL CHIP', 'AUX CHIP A', 'AUX CHIP B', 'AUX CHIP C'];

function badgeClass(value: string): string {
  const k = value.trim().toUpperCase();
  if (k === 'HIGH' || k === 'ALERT') return 'badge is-high';
  if (k === 'MEDIUM') return 'badge is-medium';
  if (k === 'LOW') return 'badge is-low';
  if (k === 'PASSED') return 'badge is-pass';
  if (k === 'VETO' || k === 'FAILED' || k === 'REJECTED') return 'badge is-veto';
  return 'badge is-neutral';
}

function googleEarthUrl(lat: number, lon: number): string {
  return `https://earth.google.com/web/search/${lat},${lon}`;
}

/**
 * Right-side case slide-over with three tabs:
 *   1. EXECUTIVE BRIEF        — zero-jargon plain-English view (Role 09 contract)
 *   2. EVIDENCE               — BEFORE/AFTER swipe over audit.panels chips
 *   3. PHYSICS & PROVENANCE   — exact deltas, gates, granules, COGs, SHA-256
 * Every rendered value traces back to the manifest — nothing is invented here.
 */
export default function CaseDrawer({ caseFile, sectorName, onClose, onOpenLightbox }: CaseDrawerProps) {
  const [tab, setTab] = useState<TabId>('brief');
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<number | null>(null);
  const caseId = caseFile?.case_id ?? null;

  useEffect(() => {
    setTab('brief');
  }, [caseId]);

  useEffect(() => {
    if (!caseFile) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [caseFile, onClose]);

  useEffect(() => {
    return () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    };
  }, []);

  if (!caseFile) return null;
  const c = caseFile;
  const gpsText = coordText(c.coordinates_dd);

  async function copyGps(): Promise<void> {
    let ok = false;
    try {
      await navigator.clipboard.writeText(gpsText);
      ok = true;
    } catch {
      // Clipboard API unavailable (permissions / insecure context) — manual fallback.
      const ta = document.createElement('textarea');
      ta.value = gpsText;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      ta.remove();
    }
    setCopied(ok);
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(false), 1600);
  }

  function downloadGeoJson(): void {
    const blob = new Blob([JSON.stringify(caseGeoJSON(c), null, 2)], { type: 'application/geo+json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${c.case_id}.geojson`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const beforePath = c.audit.panels[0] ?? '';
  const afterPath = c.audit.panels[1] ?? '';
  const swipeReady = beforePath !== '' && afterPath !== '';
  const auxPanels = c.audit.panels.slice(2, 6);
  const gates = gatesList(c.audit.gates);
  const deltas = c.audit.deltas;

  return (
    <aside
      className="drawer is-open"
      data-testid="case-drawer"
      role="dialog"
      aria-label={`Case file ${c.case_id}: ${c.title}`}
    >
      <header className="drawer-head">
        <div className="drawer-head-text">
          <div className="drawer-kicker mono">
            {c.case_id}
            {sectorName ? ` · ${sectorName}` : ''}
          </div>
          <h2 className="drawer-title">{c.title}</h2>
        </div>
        <button className="drawer-close" data-testid="drawer-close" aria-label="Close case file" onClick={onClose}>
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M2 2 L12 12" />
            <path d="M12 2 L2 12" />
          </svg>
        </button>
      </header>

      <div className="drawer-tabs" role="tablist" aria-label="Case file tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`tab-${t.id}`}
            data-testid={t.testId}
            className={`drawer-tab${tab === t.id ? ' is-active' : ''}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="drawer-body">
        {tab === 'brief' && (
          <div role="tabpanel" id="panel-brief" aria-labelledby="tab-brief">
            <div className="badges">
              <span className={badgeClass(c.verdict)}>VERDICT: {c.verdict}</span>
              <span className={badgeClass(c.confidence)}>CONFIDENCE: {c.confidence}</span>
              <span className={badgeClass(c.verdicts.skeptic)}>SKEPTIC REVIEW: {c.verdicts.skeptic}</span>
            </div>
            <p className="drawer-headline">{c.headline}</p>
            <ul className="bullets">
              {c.brief_bullets.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
            <div className="gps-row">
              <span className="gps-val mono" data-testid="drawer-gps">
                {gpsText}
              </span>
              <button
                className={`gps-copy mono${copied ? ' is-copied' : ''}`}
                onClick={copyGps}
                aria-label="Copy GPS coordinates to clipboard"
                data-testid="drawer-copy-gps"
              >
                {copied ? 'COPIED' : 'COPY GPS'}
              </button>
            </div>
            <a
              className="geo-link mono"
              href={googleEarthUrl(c.coordinates_dd[1], c.coordinates_dd[0])}
              target="_blank"
              rel="noreferrer"
              data-testid="geo-link"
            >
              <svg width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
                <circle cx="6.5" cy="6.5" r="5.5" />
                <path d="M1 6.5 H12 M6.5 1 C9 3.4 9 9.6 6.5 12 C4 9.6 4 3.4 6.5 1 Z" />
              </svg>
              OPEN IN GOOGLE EARTH
            </a>
            <div className="kv-grid">
              <div className="kv">
                <span>AREA</span>
                <span>{formatArea(c.area_m2)}</span>
              </div>
              <div className="kv">
                <span>FIRST SEEN</span>
                <span>{formatUtcDate(c.first_seen_utc)}</span>
              </div>
              <div className="kv">
                <span>LAST SEEN</span>
                <span>{formatUtcDate(c.last_seen_utc)}</span>
              </div>
              <div className="kv">
                <span>SECTOR</span>
                <span>{sectorName ?? c.sector_id}</span>
              </div>
              <div className="kv">
                <span>CASE ID</span>
                <span>{c.case_id}</span>
              </div>
            </div>
            <h3 className="sec-title">WHAT HAPPENED, STEP BY STEP</h3>
            <ol className="timeline">
              {c.timeline.map((e, i) => (
                <li key={i}>
                  <span className="tl-utc mono">{formatUtc(e.utc)}</span>
                  <span className="tl-event">{e.event}</span>
                </li>
              ))}
            </ol>
            <h3 className="sec-title">FIELD ASSESSMENT</h3>
            <p className="verdict-note">{c.verdicts.prosecutor}</p>
            <h3 className="sec-title">INDEPENDENT SKEPTIC CHECK</h3>
            <p className="verdict-note">{c.verdicts.skeptic}</p>
          </div>
        )}

        {tab === 'evidence' && (
          <div role="tabpanel" id="panel-evidence" aria-labelledby="tab-evidence">
            <h3 className="sec-title">BEFORE / AFTER — SAME SPOT, TWO PASSES</h3>
            <p className="hint">
              Drag the amber line (or use the slider below) to wipe between the first satellite
              pass and the latest one.
            </p>
            {swipeReady ? (
              <SwipeCompare
                beforePath={beforePath}
                afterPath={afterPath}
                beforeLabel="BEFORE · FIRST PASS"
                afterLabel="AFTER · LATEST PASS"
              />
            ) : (
              <div className="panel-grid" data-testid="evidence-fallback">
                <div className="panel-card">
                  <div className="panel-label">BEFORE · FIRST PASS</div>
                  <div className="panel-media">
                    <PanelMedia path={beforePath} alt="First-pass radar panel" />
                  </div>
                </div>
                <div className="panel-card">
                  <div className="panel-label">AFTER · LATEST PASS</div>
                  <div className="panel-media">
                    <PanelMedia path={afterPath} alt="Latest-pass radar panel" />
                  </div>
                </div>
              </div>
            )}
            <h3 className="sec-title">SUPPORTING CHIPS</h3>
            <div className="panel-grid">
              {auxPanels.map((p, i) => (
                <div className="panel-card" key={i}>
                  <div className="panel-label">{AUX_LABELS[i] ?? `CHIP ${i + 1}`}</div>
                  <button
                    className="gal-chip-btn"
                    aria-label={`Open ${AUX_LABELS[i] ?? `chip ${i + 1}`} in lightbox`}
                    onClick={() =>
                      onOpenLightbox({
                        images: [
                          ...(beforePath ? [{ path: beforePath, caption: `${c.case_id} · SAR BEFORE (T0)` }] : []),
                          ...(afterPath ? [{ path: afterPath, caption: `${c.case_id} · SAR AFTER (T1)` }] : []),
                          ...auxPanels.map((pp, j) => ({
                            path: pp,
                            caption: `${c.case_id} · ${AUX_LABELS[j] ?? `CHIP ${j + 1}`}`,
                          })),
                        ],
                        index: 2 + i,
                      })
                    }
                  >
                    <div className="panel-media">
                      <PanelMedia path={p} alt={AUX_LABELS[i] ?? `Evidence chip ${i + 1}`} />
                    </div>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'physics' && (
          <div role="tabpanel" id="panel-physics" aria-labelledby="tab-physics">
            <h3 className="sec-title">MEASURED DELTAS (EXACT)</h3>
            <div className="table-wrap">
              <table className="data">
                <tbody>
                  <tr>
                    <td>dHH_db</td>
                    <td>{deltas.dHH_db}</td>
                  </tr>
                  <tr>
                    <td>dHV_db</td>
                    <td>{deltas.dHV_db}</td>
                  </tr>
                  <tr>
                    <td>dCPR_db</td>
                    <td>{deltas.dCPR_db}</td>
                  </tr>
                  <tr>
                    <td>rho_drop</td>
                    <td>{deltas.rho_drop}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 className="sec-title">GATE DISCIPLINE (G0–G7)</h3>
            <div className="gate-grid">
              {gates.map((g) => (
                <div key={g.id} className={`gate ${g.pass ? 'is-pass' : 'is-fail'}`}>
                  <span className="gate-id">{g.label}</span>
                  <span className="gate-res">{g.pass ? 'PASS' : 'FAIL'}</span>
                </div>
              ))}
            </div>
            <h3 className="sec-title">RAW KPI — BYTE-EXACT FROM FEED</h3>
            <div className="kv-grid">
              <div className="kv">
                <span>AREA_M2</span>
                <span data-testid="drawer-area-raw">{String(c.area_m2)}</span>
              </div>
              <div className="kv">
                <span>COORDINATES_DD</span>
                <span data-testid="drawer-coords">{gpsText}</span>
              </div>
            </div>
            <h3 className="sec-title">GRANULES</h3>
            <ul className="gran-list">
              {c.audit.granules.map((g, i) => (
                <li key={i}>{g}</li>
              ))}
            </ul>
            <h3 className="sec-title">COG PRODUCTS</h3>
            <div className="table-wrap">
              <table className="data">
                <tbody>
                  <tr>
                    <td>t0_hh</td>
                    <td>{c.audit.cogs.t0_hh || '—'}</td>
                  </tr>
                  <tr>
                    <td>t1_hh</td>
                    <td>{c.audit.cogs.t1_hh || '—'}</td>
                  </tr>
                  <tr>
                    <td>delta_z</td>
                    <td>{c.audit.cogs.delta_z || '—'}</td>
                  </tr>
                  <tr>
                    <td>pol_rgb</td>
                    <td>{c.audit.cogs.pol_rgb || '—'}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <h3 className="sec-title">SHA-256 PROVENANCE — INPUTS</h3>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>ARTIFACT</th>
                    <th>SHA-256</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(c.audit.sha256.inputs).map(([k, v]) => (
                    <tr key={k}>
                      <td>{k}</td>
                      <td>{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h3 className="sec-title">SHA-256 PROVENANCE — OUTPUTS</h3>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>ARTIFACT</th>
                    <th>SHA-256</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(c.audit.sha256.outputs).map(([k, v]) => (
                    <tr key={k}>
                      <td>{k}</td>
                      <td>{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button className="btn-dl mono" data-testid="btn-geojson" onClick={downloadGeoJson}>
              <svg width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
                <path d="M6.5 1 V8 M3.5 5.5 L6.5 8.5 L9.5 5.5" />
                <path d="M1.5 10.5 H11.5" />
              </svg>
              DOWNLOAD CASE GEOJSON
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
