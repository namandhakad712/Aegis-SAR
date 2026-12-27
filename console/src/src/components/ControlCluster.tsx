interface ControlClusterProps {
  xrayActive: boolean;
  onToggleXray: () => void;
  confounderCount: number;
  showConfounders: boolean;
  onToggleConfounders: () => void;
  onResetView: () => void;
}

export default function ControlCluster({
  xrayActive,
  onToggleXray,
  confounderCount,
  showConfounders,
  onToggleConfounders,
  onResetView,
}: ControlClusterProps) {
  return (
    <div className="hud hud-tr">
      <button
        className={`btn-ctl${xrayActive ? ' is-on' : ''}`}
        data-testid="xray-toggle"
        aria-pressed={xrayActive}
        onClick={onToggleXray}
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
          <circle cx="7" cy="7" r="5.5" />
          <path d="M7 1.5 A5.5 5.5 0 0 1 12.5 7 L7 7 Z" fill="currentColor" stroke="none" opacity="0.45" />
        </svg>
        X-RAY LENS
      </button>
      <button
        className={`btn-ctl${showConfounders ? ' is-on-amber' : ''}`}
        data-testid="confounder-toggle"
        aria-pressed={showConfounders}
        onClick={onToggleConfounders}
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
          <path d="M2 4 L7 1.5 L12 4 L7 6.5 Z" />
          <path d="M2 7.5 L7 5 L12 7.5 L7 10 Z" />
          <path d="M2 11 L7 8.5 L12 11" />
        </svg>
        SHOW REJECTED CONFOUNDERS
        <span className="count-chip">{confounderCount}</span>
      </button>
      <button className="btn-ctl" data-testid="reset-view" onClick={onResetView}>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
          <circle cx="7" cy="7" r="5.5" />
          <path d="M7 0.5 V3 M7 11 V13.5 M0.5 7 H3 M11 7 H13.5" />
        </svg>
        RESET VIEW
      </button>
    </div>
  );
}
