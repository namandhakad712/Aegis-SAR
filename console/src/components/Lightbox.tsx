import { useEffect, useMemo, useRef, useState } from 'react';
import { PanelMedia } from './SwipeCompare';
import { resolveAssetPath } from '../lib/util';
import type { EpochChips } from '../lib/manifest';

export interface LightboxFrame {
  tag: string;
  sensor: 'SAR' | 'OPTICAL' | 'X-RAY';
  path: string;
  plain?: string;
  date: string;
  caption: string;
}

export interface LightboxProps {
  frames: LightboxFrame[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
}

type SensorFilter = 'ALL' | 'OPTICAL' | 'SAR' | 'X-RAY';

/**
 * v8 FULL-SCREEN LIGHTBOX — one viewer for Map Dossier, Gallery and Audit.
 * Swipe mode, Side-by-Side, epoch time-lapse (`<-`/`->` step, Space plays),
 * sensor tabs (OPTICAL / SAR / X-RAY Δ), polygon contour toggle (annotated
 * vs plain chip), 1x/2x/4x zoom + pan, GPS in caption, Esc closes.
 */
export default function Lightbox({ frames, index, onIndex, onClose }: LightboxProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [sideBySide, setSideBySide] = useState(false);
  const [sensor, setSensor] = useState<SensorFilter>('ALL');
  const [annotated, setAnnotated] = useState(true);
  const [playing, setPlaying] = useState(false);
  const dragRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const playRef = useRef<number | null>(null);

  const filtered = useMemo(
    () => (sensor === 'ALL' ? frames : frames.filter((f) => f.sensor === sensor)),
    [frames, sensor],
  );
  const safeIdx = Math.min(index, Math.max(0, filtered.length - 1));
  const cur = filtered[safeIdx];
  const next = filtered[(safeIdx + 1) % Math.max(1, filtered.length)];

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [safeIdx, sensor, sideBySide, annotated]);

  // epoch time-lapse playback
  useEffect(() => {
    if (playRef.current !== null) {
      window.clearInterval(playRef.current);
      playRef.current = null;
    }
    if (playing && filtered.length > 1) {
      playRef.current = window.setInterval(() => {
        onIndex((safeIdx + 1) % filtered.length);
      }, 1400);
    }
    return () => {
      if (playRef.current !== null) {
        window.clearInterval(playRef.current);
        playRef.current = null;
      }
    };
  }, [playing, filtered.length, safeIdx, onIndex]);

  useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' && !sideBySide) onIndex(Math.min(safeIdx + 1, filtered.length - 1));
      if (e.key === 'ArrowLeft' && !sideBySide) onIndex(Math.max(safeIdx - 1, 0));
      if (e.key === ' ') {
        e.preventDefault();
        setPlaying((p) => !p);
      }
      if (e.key === '0') {
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }
      if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(4, z * 2));
      if (e.key === '-') setZoom((z) => Math.max(1, z / 2));
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [safeIdx, filtered.length, onClose, onIndex, sideBySide]);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>): void {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
  }
  function onPointerMove(e: React.PointerEvent<HTMLDivElement>): void {
    const d = dragRef.current;
    if (!d) return;
    setPan({ x: d.px + (e.clientX - d.x), y: d.py + (e.clientY - d.y) });
  }
  function onPointerUp(e: React.PointerEvent<HTMLDivElement>): void {
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* released */
    }
  }

  const srcFor = (f: LightboxFrame | undefined, plainWanted: boolean): string => {
    if (!f) return '';
    return plainWanted && f.plain ? f.plain : f.path;
  };
  const zoomBtn = (z: number, testId: string): React.ReactNode => (
    <button
      className={`btn-dl mono${zoom === z ? ' is-on' : ''}`}
      data-testid={testId}
      onClick={() => setZoom(z)}
    >
      {z}x
    </button>
  );

  return (
    <div className="lightbox" data-testid="lightbox" role="dialog" aria-modal="true" aria-label="Evidence lightbox">
      <header className="lightbox-bar">
        <span className="mono lightbox-cap">
          {sideBySide ? `${cur?.caption ?? ''} vs ${next?.caption ?? ''}` : cur?.caption ?? ''}
        </span>
        <span className="lightbox-tools">
          {(['OPTICAL', 'SAR', 'X-RAY'] as SensorFilter[]).map((s) => (
            <button
              key={s}
              className={`btn-dl mono${sensor === s ? ' is-on' : ''}`}
              data-testid={`lb-sensor-${s}`}
              onClick={() => {
                setSensor(sensor === s ? 'ALL' : s);
                onIndex(0);
              }}
            >
              {s}
            </button>
          ))}
          <button
            className="btn-dl mono"
            data-testid="lb-polygon"
            aria-pressed={!annotated}
            onClick={() => setAnnotated((v) => !v)}
          >
            {annotated ? 'POLYGON: ON' : 'POLYGON: OFF'}
          </button>
          <button className="btn-dl mono" data-testid="lb-play" aria-pressed={playing} onClick={() => setPlaying((p) => !p)}>
            {playing ? '❚❚' : '▶'}
          </button>
          <button className="btn-dl mono" data-testid="lb-compare" onClick={() => setSideBySide((v) => !v)}>
            {sideBySide ? 'SWIPE' : 'SIDE-BY-SIDE'}
          </button>
          {zoomBtn(1, 'lb-zoom1')}
          {zoomBtn(2, 'lb-zoom2')}
          {zoomBtn(4, 'lb-zoom4')}
          <a className="btn-dl mono" href={resolveAssetPath(cur?.path ?? '')} download data-testid="lb-download">
            DOWNLOAD
          </a>
          <button className="btn-dl mono" data-testid="lightbox-close" onClick={onClose} aria-label="Close lightbox">
            ✕ ESC
          </button>
        </span>
      </header>
      <div
        className="lightbox-stage"
        data-testid="lightbox-stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {sideBySide ? (
          <div className="lightbox-pair">
            <figure>
              <PanelMedia path={srcFor(cur, !annotated)} alt={cur?.caption ?? ''} />
              <figcaption className="mono">{cur?.caption}</figcaption>
            </figure>
            <figure>
              <PanelMedia path={srcFor(next, !annotated)} alt={next?.caption ?? ''} />
              <figcaption className="mono">{next?.caption}</figcaption>
            </figure>
          </div>
        ) : (
          cur && (
            <img
              src={resolveAssetPath(srcFor(cur, !annotated))}
              alt={cur.caption}
              data-testid="lightbox-img"
              draggable={false}
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                cursor: zoom > 1 ? 'grab' : 'default',
              }}
            />
          )
        )}
      </div>
      {filtered.length > 1 && (
        <nav className="lightbox-strip" aria-label="Epoch frames">
          {filtered.map((f, i) => (
            <button
              key={f.path + i}
              className={`lb-strip-btn${i === safeIdx ? ' is-active' : ''}`}
              data-testid={`lb-strip-${f.sensor}-${f.tag}`}
              onClick={() => onIndex(i)}
              title={`${f.sensor} ${f.tag} ${f.date}`}
            >
              <img src={resolveAssetPath(srcFor(f, false))} alt="" loading="lazy" />
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}

/** Build the lightbox frame list from a case's pre-rendered epoch chips. */
export function framesFromChips(chips: EpochChips[], caseId: string): LightboxFrame[] {
  const out: LightboxFrame[] = [];
  for (const c of chips) {
    if (c.opt) {
      out.push({ tag: c.tag, sensor: 'OPTICAL', path: c.opt, plain: c.optPlain, date: c.tag, caption: `${caseId} · OPTICAL ${c.tag}` });
    }
    if (c.sar) {
      out.push({ tag: c.tag, sensor: 'SAR', path: c.sar, plain: c.sarPlain, date: c.tag, caption: `${caseId} · SAR ${c.tag}` });
    }
    if (c.xray) {
      out.push({ tag: c.tag, sensor: 'X-RAY', path: c.xray, date: c.tag, caption: `${caseId} · X-RAY ${c.tag}` });
    }
  }
  return out;
}
