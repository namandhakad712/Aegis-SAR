export type ConsoleView = 'globe' | 'evidence' | 'telemetry';

const VIEWS: { id: ConsoleView; label: string; testId: string }[] = [
  { id: 'globe', label: '3D GLOBE', testId: 'nav-globe' },
  { id: 'evidence', label: 'EVIDENCE GALLERY', testId: 'nav-evidence' },
  { id: 'telemetry', label: 'SWARM TELEMETRY', testId: 'nav-telemetry' },
];

export interface TopNavProps {
  view: ConsoleView;
  onChange: (v: ConsoleView) => void;
}

/** Top command switcher between the three console views. */
export default function TopNav({ view, onChange }: TopNavProps) {
  return (
    <nav className="view-nav" aria-label="Console views" data-testid="top-nav">
      {VIEWS.map((v) => (
        <button
          key={v.id}
          className={`view-nav-btn mono${view === v.id ? ' is-active' : ''}`}
          data-testid={v.testId}
          aria-pressed={view === v.id}
          onClick={() => onChange(v.id)}
        >
          {v.label}
        </button>
      ))}
    </nav>
  );
}
