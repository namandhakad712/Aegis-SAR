import { CONFIDENCE_COLORS } from '../lib/manifest';

const ITEMS: { label: string; color: string }[] = [
  { label: 'HIGH', color: CONFIDENCE_COLORS.high },
  { label: 'MEDIUM', color: CONFIDENCE_COLORS.medium },
  { label: 'LOW', color: CONFIDENCE_COLORS.low },
  { label: 'REJECTED', color: CONFIDENCE_COLORS.rejected },
];

export default function Legend() {
  return (
    <div className="legend glass" aria-label="Marker legend">
      {ITEMS.map((it) => (
        <span className="legend-item" key={it.label}>
          <span className="legend-dot" style={{ color: it.color }} />
          {it.label}
        </span>
      ))}
    </div>
  );
}
