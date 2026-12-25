import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { resolveAssetPath } from '../lib/util';

/** Image with honest failure state — a missing chip never renders as a broken img. */
export function PanelMedia({ path, alt }: { path: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [path]);
  if (!path || failed) {
    return (
      <div className="panel-missing" data-testid="panel-unavailable">
        <span>PANEL UNAVAILABLE</span>
        <small>{path ? 'SOURCE NOT PUBLISHED' : 'NOT IN FEED'}</small>
      </div>
    );
  }
  return <img src={resolveAssetPath(path)} alt={alt} loading="lazy" onError={() => setFailed(true)} />;
}

export interface SwipeCompareProps {
  beforePath: string;
  afterPath: string;
  beforeLabel: string;
  afterLabel: string;
  testIdPrefix?: string;
}

/** Draggable BEFORE/AFTER wipe — pointer events cover mouse, pen and touch. */
export function SwipeCompare({
  beforePath,
  afterPath,
  beforeLabel,
  afterLabel,
  testIdPrefix = 'evidence',
}: SwipeCompareProps) {
  const [pos, setPos] = useState(55);
  const draggingRef = useRef(false);
  const boxRef = useRef<HTMLDivElement | null>(null);

  function setFromClientX(clientX: number): void {
    const box = boxRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    if (rect.width <= 0) return;
    setPos(Math.min(97, Math.max(3, ((clientX - rect.left) / rect.width) * 100)));
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>): void {
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;
    setFromClientX(e.clientX);
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>): void {
    if (!draggingRef.current) return;
    setFromClientX(e.clientX);
  }

  function onPointerEnd(e: ReactPointerEvent<HTMLDivElement>): void {
    draggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // pointer already released
    }
  }

  return (
    <>
      <div
        className="swipe"
        ref={boxRef}
        data-testid={`${testIdPrefix}-swipe`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      >
        <img className="swipe-img" src={resolveAssetPath(afterPath)} alt={afterLabel} draggable={false} />
        <div className="swipe-before" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
          <img className="swipe-img" src={resolveAssetPath(beforePath)} alt={beforeLabel} draggable={false} />
        </div>
        <div className="swipe-divider" style={{ left: `${pos}%` }} aria-hidden="true">
          <span className="swipe-grip">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4">
              <path d="M4 2 L1.5 6 L4 10" />
              <path d="M8 2 L10.5 6 L8 10" />
            </svg>
          </span>
        </div>
        <span className="swipe-tag is-left">{beforeLabel}</span>
        <span className="swipe-tag is-right">{afterLabel}</span>
      </div>
      <input
        className="swipe-range"
        type="range"
        min={3}
        max={97}
        step={1}
        value={Math.round(pos)}
        onChange={(e) => setPos(Number(e.target.value))}
        aria-label="Drag to compare the first pass with the latest pass"
        data-testid={`${testIdPrefix}-swipe-range`}
      />
    </>
  );
}
