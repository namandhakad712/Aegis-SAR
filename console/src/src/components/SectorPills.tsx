import type { ManifestSector } from '../lib/manifest';

interface SectorPillsProps {
  sectors: ManifestSector[];
  activeId: string;
  onSelect: (id: string) => void;
}

export default function SectorPills({ sectors, activeId, onSelect }: SectorPillsProps) {
  return (
    <div className="pills" role="tablist" aria-label="Sectors" data-testid="sector-pills">
      <button
        className={`pill${activeId === 'ALL' ? ' is-active' : ''}`}
        data-testid="sector-pill-ALL"
        role="tab"
        aria-selected={activeId === 'ALL'}
        onClick={() => onSelect('ALL')}
      >
        ALL
      </button>
      {sectors.map((s) => (
        <button
          key={s.id}
          className={`pill${activeId === s.id ? ' is-active' : ''}`}
          data-testid={`sector-pill-${s.id}`}
          role="tab"
          aria-selected={activeId === s.id}
          onClick={() => onSelect(s.id)}
          title={s.name}
        >
          {s.name}
        </button>
      ))}
    </div>
  );
}
