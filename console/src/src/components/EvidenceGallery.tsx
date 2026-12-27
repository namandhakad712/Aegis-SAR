import { useState } from 'react';
import { coordText, formatArea, formatUtcDate } from '../lib/format';
import { type Manifest, type ManifestCase } from '../lib/manifest';
import { PanelMedia, SwipeCompare } from './SwipeCompare';
import type { LightboxImage } from './Lightbox';

export interface EvidenceGalleryProps {
  manifest: Manifest;
  onFlyToCase: (caseId: string) => void;
  onOpenLightbox: (lb: { images: LightboxImage[]; index: number }) => void;
}

function badgeClass(value: string): string {
  const k = value.trim().toUpperCase();
  if (k === 'HIGH') return 'badge is-high';
  if (k === 'MEDIUM') return 'badge is-medium';
  if (k === 'LOW') return 'badge is-low';
  if (k.startsWith('SKEPTIC_CANNOT')) return 'badge is-pass';
  if (k.startsWith('SKEPTIC_REJECTED')) return 'badge is-veto';
  return 'badge is-neutral';
}

function gpsCopyState(): [boolean, (v: boolean) => void] {
  return useState(false);
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

/**
 * VIEW 2 — Evidence Gallery: immediate visual proof. One card per VERIFIED
 * case, each carrying the real before/after SAR swipe, the Δ double-bounce
 * chip, optical corroboration (or its honest absence), the prosecutor and
 * skeptic quotes verbatim, exact GPS, and a one-click fly-to-3D.
 */
export default function EvidenceGallery({ manifest, onFlyToCase, onOpenLightbox }: EvidenceGalleryProps) {
  const cases = manifest.cases.filter((c) => !c.confounder);

  return (
    <section className="view-layer" data-testid="evidence-gallery" aria-label="Evidence gallery">
      <header className="view-head">
        <div>
          <h2 className="view-title">EVIDENCE GALLERY</h2>
          <p className="view-sub">
            Every case below survived the prosecutor-vs-skeptic vision court on real{' '}
            {manifest.cases.length > 0 ? '10 m' : '—'} pixels. Drag the amber line on any card to
            wipe between the first and latest satellite pass.
          </p>
        </div>
        <div className="view-count mono">
          <span className="badge is-high">{cases.length} VERIFIED</span>
          <span className="badge is-neutral">{manifest.confounders.length} REJECTED NOISE</span>
        </div>
      </header>

      <div className="gal-grid">
        {cases.map((c) => (
          <GalleryCard key={c.case_id} c={c} onFlyToCase={onFlyToCase} onOpenLightbox={onOpenLightbox} />
        ))}
      </div>
    </section>
  );
}

function GalleryCard({
  c,
  onFlyToCase,
  onOpenLightbox,
}: {
  c: ManifestCase;
  onFlyToCase: (id: string) => void;
  onOpenLightbox: (lb: { images: LightboxImage[]; index: number }) => void;
}) {
  const [copied, setCopied] = gpsCopyState();
  const before = c.audit.panels[0] ?? '';
  const after = c.audit.panels[1] ?? '';
  const chips = c.audit.panels.slice(2, 5);
  const chipLabels = ['Δ CHANGE HEATMAP', 'SENTINEL-2 OPTICAL', 'OPTICAL · FIRST PASS'];
  const gpsText = coordText(c.coordinates_dd);

  async function onCopy(): Promise<void> {
    setCopied(await copyText(gpsText));
    window.setTimeout(() => setCopied(false), 1600);
  }

  const lightboxImages: LightboxImage[] = [
    ...(before ? [{ path: before, caption: `${c.case_id} · SAR BEFORE (T0)` }] : []),
    ...(after ? [{ path: after, caption: `${c.case_id} · SAR AFTER (T1)` }] : []),
    ...c.audit.panels.slice(2).map((p, i) => ({
      path: p,
      caption: `${c.case_id} · ${chipLabels[i] ?? `CHIP ${i + 1}`}`,
    })),
  ];

  return (
    <article className="gal-card" data-testid="evidence-card">
      <div className="gal-kicker mono">
        {c.case_id} · {c.confidence} CONFIDENCE
      </div>
      <h3 className="gal-headline">{c.headline}</h3>

      {before && after ? (
        <SwipeCompare
          beforePath={before}
          afterPath={after}
          beforeLabel="BEFORE · FIRST PASS"
          afterLabel="AFTER · LATEST PASS"
          testIdPrefix={`gal-${c.case_id}`}
        />
      ) : (
        <div className="panel-missing" data-testid="panel-unavailable">
          <span>PANEL UNAVAILABLE</span>
          <small>NOT IN FEED</small>
        </div>
      )}

      <div className="gal-chips">
        {chips.map((p, i) => (
          <figure key={i} className="gal-chip">
            <button
              className="gal-chip-btn"
              aria-label={`Open ${chipLabels[i] ?? `chip ${i + 1}`} in lightbox`}
              onClick={() => onOpenLightbox({ images: lightboxImages, index: 2 + i })}
            >
              <PanelMedia path={p} alt={chipLabels[i] ?? `chip ${i + 1}`} />
            </button>
            <figcaption className="mono">{chipLabels[i] ?? `CHIP ${i + 1}`}</figcaption>
          </figure>
        ))}
      </div>

      <div className="badges">
        <span className={badgeClass(c.confidence)}>CONFIDENCE: {c.confidence}</span>
        <span className="badge is-pass">PROSECUTOR SAW THE CHANGE</span>
        <span className={badgeClass('SKEPTIC_CANNOT_REJECT')}>SKEPTIC COULD NOT REJECT</span>
      </div>

      <blockquote className="gal-quote">
        <span className="gal-quote-role mono">PROSECUTOR</span>
        {c.verdicts.prosecutor}
      </blockquote>
      <blockquote className="gal-quote">
        <span className="gal-quote-role mono">SKEPTIC</span>
        {c.verdicts.skeptic}
      </blockquote>

      <div className="gal-meta mono">
        <span>AREA {formatArea(c.area_m2)}</span>
        <span>
          WINDOW {formatUtcDate(c.first_seen_utc)} → {formatUtcDate(c.last_seen_utc)}
        </span>
      </div>

      <div className="gal-actions">
        <span className="gps-val mono">{gpsText}</span>
        <button
          className={`gps-copy mono${copied ? ' is-copied' : ''}`}
          onClick={onCopy}
          aria-label="Copy GPS coordinates to clipboard"
          data-testid="gal-copy-gps"
        >
          {copied ? 'COPIED' : 'COPY GPS'}
        </button>
        <a
          className="geo-link mono"
          href={`https://earth.google.com/web/search/${c.coordinates_dd[1]},${c.coordinates_dd[0]}`}
          target="_blank"
          rel="noreferrer"
          data-testid="gal-geo-link"
        >
          GOOGLE EARTH
        </a>
        <button className="btn-dl mono gal-fly" onClick={() => onFlyToCase(c.case_id)} data-testid="gal-fly">
          FLY TO 3D MAP
        </button>
      </div>
    </article>
  );
}
