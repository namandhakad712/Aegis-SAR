import { resolveAssetPath } from '../lib/util';
import type { ManifestCase } from '../lib/manifest';

export interface FilmstripProps {
  caseFile: ManifestCase | null;
  pinA: number;
  pinB: number;
  playing: boolean;
  onPinA: (i: number) => void;
  onPinB: (i: number) => void;
  onPlayToggle: () => void;
}

/**
 * v8 BOTTOM FILMSTRIP — docked 96px grid row under the map (never floating).
 * Real pre-rendered epoch thumbnails T0..Tn with exact dates; PLAY cycles the
 * live draped raster frame-by-frame; any epoch can be pinned as A (before)
 * or B (after) for the live on-map curtain.
 */
export default function Filmstrip({ caseFile, pinA, pinB, playing, onPinA, onPinB, onPlayToggle }: FilmstripProps) {
  const chips = caseFile?.epochChips ?? [];
  const epochs = caseFile?.epochs ?? [];
  if (!caseFile || epochs.length === 0) {
    return (
      <div className="filmstrip is-empty mono" data-testid="filmstrip">
        <span>SELECT A TARGET TO LOAD ITS MULTI-EPOCH TIMELINE</span>
      </div>
    );
  }
  return (
    <div className="filmstrip" data-testid="filmstrip" aria-label="Epoch filmstrip">
      <button
        className="film-play mono"
        data-testid="film-play"
        aria-pressed={playing}
        onClick={onPlayToggle}
      >
        {playing ? '❚❚ PAUSE' : '▶ PLAY'}
      </button>
      <div className="film-strip">
        {epochs.map((ep, i) => {
          const chip = chips[Math.min(i, chips.length - 1)];
          const thumb = chip?.opt ?? chip?.sar ?? chip?.xray ?? '';
          const isB = i === pinB;
          const isA = i === pinA;
          return (
            <div key={ep.tag} className={`film-cell${isB ? ' is-b' : ''}${isA ? ' is-a' : ''}`}>
              <button
                className="film-thumb-btn"
                data-testid={`film-${ep.tag}`}
                onClick={() => onPinB(i)}
                title={`${ep.tag} · ${ep.date || ep.utc.slice(0, 10)}`}
              >
                {thumb ? (
                  <img src={resolveAssetPath(thumb)} alt={`${ep.tag} ${ep.date}`} loading="lazy" />
                ) : (
                  <span className="film-nothumb mono">N/A</span>
                )}
              </button>
              <span className="film-meta mono">
                <b>{ep.tag}</b> {ep.date || ep.utc.slice(0, 10)}
              </span>
              <button
                className={`film-pin mono${isA ? ' is-active' : ''}`}
                data-testid={`pin-a-${ep.tag}`}
                title="Pin as BEFORE (A)"
                onClick={() => onPinA(i)}
              >
                A
              </button>
            </div>
          );
        })}
      </div>
      <div className="film-pins mono" data-testid="film-pins">
        A:{epochs[Math.min(pinA, epochs.length - 1)]?.tag} | B:{epochs[Math.min(pinB, epochs.length - 1)]?.tag}
      </div>
    </div>
  );
}
