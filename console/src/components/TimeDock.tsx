import { formatUtc } from '../lib/format';
import type { TimelineEvent } from '../lib/manifest';

interface TimeDockProps {
  events: TimelineEvent[];
  epochIdx: number;
  playing: boolean;
  onScrub: (i: number) => void;
  onTogglePlay: () => void;
}

export default function TimeDock({ events, epochIdx, playing, onScrub, onTogglePlay }: TimeDockProps) {
  if (events.length === 0) return null;
  const max = events.length - 1;
  const current = events[Math.min(epochIdx, max)];
  return (
    <div className="dock glass" data-testid="time-dock" role="group" aria-label="4D construction timeline">
      <div className="dock-row">
        <button
          className="dock-play"
          data-testid="time-play"
          aria-pressed={playing}
          aria-label={playing ? 'Pause timeline' : 'Play timeline'}
          onClick={onTogglePlay}
        >
          {playing ? (
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
              <rect x="2" y="1.5" width="3" height="9" rx="0.8" />
              <rect x="7" y="1.5" width="3" height="9" rx="0.8" />
            </svg>
          ) : (
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
              <path d="M2.5 1.5 L10.5 6 L2.5 10.5 Z" />
            </svg>
          )}
        </button>
        <span className="dock-t mono">T{epochIdx}</span>
        <input
          className="dock-range"
          data-testid="time-range"
          type="range"
          min={0}
          max={max}
          step={1}
          value={epochIdx}
          onChange={(e) => onScrub(Number(e.target.value))}
          aria-label="Timeline epoch"
          aria-valuetext={current.utc}
        />
        <span className="dock-t mono">T{max}</span>
      </div>
      <div className="dock-info">
        <span className="dock-utc mono">{formatUtc(current.utc)}</span>
        <span className="dock-event">{current.event}</span>
      </div>
    </div>
  );
}
