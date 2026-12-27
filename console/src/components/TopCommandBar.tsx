import type { ConsoleView } from './TopNav';

export type MapMode = '2d' | 'terrain' | 'globe';

const TABS: { id: ConsoleView; label: string; testId: string }[] = [
  { id: 'map', label: 'MAP WORKSTATION', testId: 'tab-map' },
  { id: 'evidence', label: 'EVIDENCE GALLERY', testId: 'tab-evidence' },
  { id: 'telemetry', label: 'SWARM TELEMETRY', testId: 'tab-telemetry' },
];

const MODES: { id: MapMode; label: string; short: string; testId: string }[] = [
  { id: '2d', label: '2D MAP', short: '2D', testId: 'mode-2d' },
  { id: 'terrain', label: '3D TERRAIN', short: '3D', testId: 'mode-terrain' },
  { id: 'globe', label: '3D GLOBE', short: 'GLB', testId: 'mode-globe' },
];

export interface TopCommandBarProps {
  view: ConsoleView;
  onView: (v: ConsoleView) => void;
  mapMode: MapMode;
  onMapMode: (m: MapMode) => void;
  verifiedCount: number;
}

/**
 * Fixed 56px command bar — the ONLY top-level chrome. Every view offsets
 * below it (padding-top: 64px discipline), so it can never overlap a heading,
 * brand or map control at any viewport. Mobile (<768px) hides the center
 * tabs here and shows the bottom tab bar instead; the projection toggle
 * stays on the bar at all sizes.
 */
export default function TopCommandBar({ view, onView, mapMode, onMapMode, verifiedCount }: TopCommandBarProps) {
  return (
    <header className="cmdbar" data-testid="top-cmdbar">
      <div className="cmdbar-brand">
        <span className="cmdbar-mark mono">AEGIS-SAR</span>
        <span className="badge is-high mono" data-testid="cmdbar-count">
          {verifiedCount} VERIFIED
        </span>
      </div>

      <nav className="cmdbar-tabs" aria-label="Console views">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`cmdbar-tab mono${view === t.id ? ' is-active' : ''}`}
            data-testid={t.testId}
            aria-pressed={view === t.id}
            onClick={() => onView(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <div className="cmdbar-modes" role="group" aria-label="Map projection">
        {MODES.map((m) => (
          <button
            key={m.id}
            className={`cmdbar-mode mono${mapMode === m.id ? ' is-active' : ''}`}
            data-testid={m.testId}
            aria-pressed={mapMode === m.id}
            title={m.label}
            onClick={() => onMapMode(m.id)}
          >
            <span className="mode-long">{m.label}</span>
            <span className="mode-short">{m.short}</span>
          </button>
        ))}
      </div>
    </header>
  );
}

/** Mobile-only bottom tab bar (<768px). Mirrors the command bar tabs. */
export function BottomTabs({ view, onView }: { view: ConsoleView; onView: (v: ConsoleView) => void }) {
  return (
    <nav className="bottom-tabs" aria-label="Console views" data-testid="bottom-tabs">
      {TABS.map((t) => (
        <button
          key={t.id}
          className={`bottom-tab mono${view === t.id ? ' is-active' : ''}`}
          data-testid={`bottom-${t.testId}`}
          aria-pressed={view === t.id}
          onClick={() => onView(t.id)}
        >
          {t.label.replace(' WORKSTATION', '').replace('EVIDENCE ', '').replace('SWARM ', '')}
        </button>
      ))}
    </nav>
  );
}
