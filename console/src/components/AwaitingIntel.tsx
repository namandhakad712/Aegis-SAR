interface AwaitingIntelProps {
  error: string | null;
  onRetry: () => void;
}

export default function AwaitingIntel({ error, onRetry }: AwaitingIntelProps) {
  return (
    <div className="awaiting glass" data-testid="awaiting-intel" role="status">
      <div className="awaiting-radar" aria-hidden="true" />
      <h1 className="awaiting-title">AWAITING INTEL</h1>
      <p className="awaiting-sub">Sovereign Reset in progress</p>
      <div className="awaiting-meta mono">
        <div className="meta-row">
          <span>FEED</span>
          <span>/data/manifest.json</span>
        </div>
        <div className="meta-row">
          <span>SCHEMA</span>
          <span>aegis.manifest/1.0</span>
        </div>
        <div className="meta-row">
          <span>STATUS</span>
          <span>{error ?? 'ABSENT OR ZERO CASES'}</span>
        </div>
      </div>
      <p className="awaiting-note">
        The operations console renders real validated intelligence only. No synthetic or
        placeholder data is shown by design.
      </p>
      <button className="chip-btn wide" data-testid="retry-feed" onClick={onRetry}>
        RE-CHECK FEED
      </button>
    </div>
  );
}
