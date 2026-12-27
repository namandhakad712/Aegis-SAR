import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { PanelMedia } from './SwipeCompare';
import { resolveAssetPath } from '../lib/util';

export interface LightboxImage {
  path: string;
  caption: string;
}

export interface LightboxProps {
  images: LightboxImage[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
}

/**
 * B4 — Full-screen lightbox: pan/zoom 1x-4x, swipe or side-by-side compare,
 * polygon annotation carried in the rendered chips, download, Esc to close.
 */
export default function Lightbox({ images, index, onIndex, onClose }: LightboxProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [sideBySide, setSideBySide] = useState(false);
  const dragRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [index]);

  useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' && !sideBySide) onIndex(Math.min(index + 1, images.length - 1));
      if (e.key === 'ArrowLeft' && !sideBySide) onIndex(Math.max(index - 1, 0));
      if (e.key === '0') {
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }
      if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(4, z + 0.5));
      if (e.key === '-') setZoom((z) => Math.max(1, z - 0.5));
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, images.length, onClose, onIndex, sideBySide]);

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>): void {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
  }
  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>): void {
    const d = dragRef.current;
    if (!d) return;
    setPan({ x: d.px + (e.clientX - d.x), y: d.py + (e.clientY - d.y) });
  }
  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>): void {
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* released */
    }
  }

  const cur = images[index];
  const next = images[(index + 1) % images.length];

  return (
    <div className="lightbox" data-testid="lightbox" role="dialog" aria-modal="true" aria-label="Evidence lightbox">
      <header className="lightbox-bar">
        <span className="mono lightbox-cap">
          {sideBySide ? `${cur.caption} vs ${next.caption}` : cur.caption}
        </span>
        <span className="lightbox-tools">
          <button className="btn-dl mono" data-testid="lightbox-compare" onClick={() => setSideBySide((v) => !v)}>
            {sideBySide ? 'SWIPE VIEW' : 'SIDE-BY-SIDE'}
          </button>
          <a
            className="btn-dl mono"
            href={resolveAssetPath(cur.path)}
            download
            data-testid="lightbox-download"
            onClick={(e) => e.stopPropagation()}
          >
            DOWNLOAD
          </a>
          <button className="btn-dl mono" data-testid="lightbox-zoomout" onClick={() => setZoom((z) => Math.max(1, z - 0.5))}>
            −
          </button>
          <span className="mono lightbox-zoom" data-testid="lightbox-zoomval">
            {zoom.toFixed(1)}x
          </span>
          <button className="btn-dl mono" data-testid="lightbox-zoomin" onClick={() => setZoom((z) => Math.min(4, z + 0.5))}>
            +
          </button>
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
        onDoubleClick={() => {
          setZoom((z) => (z >= 4 ? 1 : Math.min(4, z + 1)));
          setPan({ x: 0, y: 0 });
        }}
      >
        {sideBySide ? (
          <div className="lightbox-pair">
            <figure>
              <PanelMedia path={cur.path} alt={cur.caption} />
              <figcaption className="mono">{cur.caption}</figcaption>
            </figure>
            <figure>
              <PanelMedia path={next.path} alt={next.caption} />
              <figcaption className="mono">{next.caption}</figcaption>
            </figure>
          </div>
        ) : (
          <img
            src={resolveAssetPath(cur.path)}
            alt={cur.caption}
            data-testid="lightbox-img"
            draggable={false}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              cursor: zoom > 1 ? 'grab' : 'zoom-in',
            }}
          />
        )}
      </div>
      {!sideBySide && images.length > 1 && (
        <nav className="lightbox-strip" aria-label="Evidence frames">
          {images.map((im, i) => (
            <button
              key={im.path + i}
              className={`lb-strip-btn${i === index ? ' is-active' : ''}`}
              data-testid={`lb-strip-${i}`}
              onClick={() => onIndex(i)}
              title={im.caption}
            >
              <img src={resolveAssetPath(im.path)} alt="" loading="lazy" />
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
