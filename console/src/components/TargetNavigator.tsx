import { useState } from 'react';
import { confidenceColor, type Manifest, type ManifestCase } from '../lib/manifest';
import { formatArea } from '../lib/format';

export interface TargetNavigatorProps {
  manifest: Manifest;
  selectedId: string | null;
  onSelect: (c: ManifestCase) => void;
  onToggle: (open: boolean) => void;
  open: boolean;
}

function tierBadge(c: ManifestCase): { label: string; cls: string } {
  if (c.tier === 'CIVIL') return { label: 'CIVIL VALIDATION', cls: 'is-medium' };
  return { label: 'STRATEGIC', cls: 'is-high' };
}

/**
 * B4 — Left Target Navigator rail: every verified finding with thumbnail,
 * corridor badge, area, confidence dot. Click = fly + auto-load drapes.
 * Collapsible on desktop; slide-up bottom sheet on mobile.
 */
type TierFilter = 'STRATEGIC' | 'CIVIL' | 'ALL';

export default function TargetNavigator({ manifest, selectedId, onSelect, onToggle, open }: TargetNavigatorProps) {
  const [filter, setFilter] = useState<TierFilter>('STRATEGIC');
  const all = manifest.cases.filter((c) => !c.confounder);
  const cases = all.filter((c) => (filter === 'ALL' ? true : (c.tier ?? 'STRATEGIC') === filter));
  return (
    <aside className={`tnav${open ? ' is-open' : ''}`} data-testid="target-navigator" aria-label="Target navigator">
      <button
        className="tnav-head mono"
        data-testid="tnav-toggle"
        aria-expanded={open}
        onClick={() => onToggle(!open)}
      >
        <span className="tnav-arrow" aria-hidden="true">
          {open ? '‹' : '›'}
        </span>
        TARGETS · {cases.length}
      </button>
      {open && (
        <div className="tnav-filters mono" role="group" aria-label="Tier filter">
          {(['STRATEGIC', 'CIVIL', 'ALL'] as TierFilter[]).map((f) => (
            <button
              key={f}
              className={`tnav-filter${filter === f ? ' is-active' : ''}`}
              data-testid={`tnav-filter-${f}`}
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
            >
              {f === 'CIVIL' ? 'CIVIL VALIDATION' : f}
            </button>
          ))}
        </div>
      )}
      {open && (
        <ul className="tnav-list">
          {cases.map((c) => {
            const tier = tierBadge(c);
            const thumb = c.audit.panels[1] || c.audit.panels[0] || '';
            return (
              <li key={c.case_id}>
                <button
                  className={`tnav-item${selectedId === c.case_id ? ' is-active' : ''}`}
                  data-testid={`tnav-item-${c.case_id}`}
                  onClick={() => onSelect(c)}
                >
                  <span className="tnav-thumb">
                    {thumb ? (
                      <img src={thumb} alt="" loading="lazy" />
                    ) : (
                      <span className="tnav-nothumb mono">NO CHIP</span>
                    )}
                  </span>
                  <span className="tnav-body">
                    <span className="tnav-title">{c.title}</span>
                    <span className="tnav-meta mono">
                      <i className="conf-dot" style={{ background: confidenceColor(c.confidence) }} aria-hidden="true" />
                      {formatArea(c.area_m2)} · {c.confidence} · {(c.epochs?.length ?? 0)} EPOCHS
                      <b className={`tier ${tier.cls}`}>{tier.label}</b>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
