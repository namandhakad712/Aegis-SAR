import { formatUtc } from '../lib/format';
import type { Manifest } from '../lib/manifest';

export default function TopStatus({ manifest }: { manifest: Manifest }) {
  return (
    <div className="brand glass" data-testid="top-status">
      <div className="brand-row">
        <svg
          className="brand-mark"
          width="18"
          height="18"
          viewBox="0 0 18 18"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          aria-hidden="true"
        >
          <circle cx="9" cy="9" r="7" />
          <circle cx="9" cy="9" r="2.2" fill="currentColor" stroke="none" />
          <path d="M9 0.5 V4 M9 14 V17.5 M0.5 9 H4 M14 9 H17.5" />
        </svg>
        <div>
          <div className="brand-name">AEGIS-SAR</div>
          <div className="brand-sub">3D TACTICAL WORKSTATION</div>
        </div>
        <span className="status-dot" aria-hidden="true" />
      </div>
      <div className="feed-line mono" data-testid="feed-status">
        FEED {manifest.schema} · CASES {manifest.cases.filter((c) => !c.confounder).length} ·
        SECTORS {manifest.sectors.length} · GENERATED {formatUtc(manifest.generated_utc)}
      </div>
    </div>
  );
}
