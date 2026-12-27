import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MapWorkstation from './components/MapWorkstation';
import Filmstrip from './components/Filmstrip';
import SectorPills from './components/SectorPills';
import ControlCluster from './components/ControlCluster';
import Legend from './components/Legend';
import AwaitingIntel from './components/AwaitingIntel';
import BootSplash from './components/BootSplash';
import CaseDrawer from './components/CaseDrawer';
import TopCommandBar, { BottomTabs, type MapMode } from './components/TopCommandBar';
import type { ConsoleView } from './components/TopNav';
import TargetNavigator from './components/TargetNavigator';
import EvidenceGallery from './components/EvidenceGallery';
import SwarmAudit from './components/SwarmAudit';
import Lightbox, { framesFromChips, type LightboxFrame } from './components/Lightbox';
import {
  loadManifest,
  sectorNameOf,
  type Manifest,
  type ManifestCase,
  type ManifestLoadResult,
} from './lib/manifest';
import { loadTelemetry, type TelemetryLoadResult } from './lib/telemetry';
import { type CameraCmd, type CameraTarget } from './lib/camera';

/**
 * AEGIS-SAR v8 — calm, docked strategic workspace.
 * Strict non-overlapping CSS Grid: 52px command bar / [left dock | center
 * viewport + bottom filmstrip]. The map canvas is its own isolated cell —
 * nothing floats over its drag track. Feed bad/absent -> honest AWAITING
 * INTEL (Law 2: zero synthetic data).
 */
export default function App() {
  const [feed, setFeed] = useState<ManifestLoadResult | null>(null);
  const [teleFeed, setTeleFeed] = useState<TelemetryLoadResult | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeSector, setActiveSector] = useState('ALL');
  const [showConfounders, setShowConfounders] = useState(false);
  const [view, setView] = useState<ConsoleView>('map');
  const [mapMode, setMapMode] = useState<MapMode>('2d');
  const [navOpen, setNavOpen] = useState(() => typeof window === 'undefined' || window.innerWidth >= 900);
  const [dossierOpen, setDossierOpen] = useState(false);
  const [epochAByCase, setEpochAByCase] = useState<Record<string, number>>({});
  const [epochBByCase, setEpochBByCase] = useState<Record<string, number>>({});
  const [playing, setPlaying] = useState(false);
  const [lightbox, setLightbox] = useState<{ frames: LightboxFrame[]; index: number; caseId: string } | null>(null);
  const [cameraCmd, setCameraCmd] = useState<CameraCmd>({ seq: 0, target: { kind: 'world' } });
  const seqRef = useRef(0);

  const manifest: Manifest | null = feed?.status === 'ok' ? feed.manifest : null;

  const loadFeed = useCallback(() => {
    setFeed(null);
    setTeleFeed(null);
    setSelectedId(null);
    setDossierOpen(false);
    setActiveSector('ALL');
    setPlaying(false);
    void loadManifest().then(setFeed);
    void loadTelemetry().then(setTeleFeed);
  }, []);

  useEffect(() => {
    loadFeed();
  }, [loadFeed]);

  const handleMapReady = useCallback(() => setMapReady(true), []);

  const flyTo = useCallback((target: CameraTarget) => {
    seqRef.current += 1;
    setCameraCmd({ seq: seqRef.current, target });
  }, []);

  const handleCaseClick = useCallback(
    (caseId: string | null) => {
      const picked = caseId ? manifest?.cases.find((c) => c.case_id === caseId) : null;
      if (!picked) {
        setSelectedId(null);
        setDossierOpen(false);
        return;
      }
      setSelectedId(picked.case_id);
      flyTo({ kind: 'case', c: picked });
    },
    [manifest, flyTo],
  );

  /** Dock card / gallery / audit fly: select + fly + load all epochs. */
  const handleSelectCase = useCallback(
    (c: ManifestCase) => {
      setView('map');
      setSelectedId(c.case_id);
      // Mobile: the open drawer sheet must never cover the curtain grip.
      if (window.innerWidth < 900) setNavOpen(false);
      flyTo({ kind: 'case', c });
    },
    [flyTo],
  );

  const handleSectorSelect = useCallback(
    (id: string) => {
      setActiveSector(id);
      setSelectedId(null);
      setDossierOpen(false);
      if (!manifest) return;
      if (id === 'ALL') {
        flyTo({ kind: 'world' });
        return;
      }
      const sector = manifest.sectors.find((s) => s.id === id);
      if (sector) flyTo({ kind: 'sector', sector });
    },
    [manifest, flyTo],
  );

  const handleResetView = useCallback(() => {
    setActiveSector('ALL');
    setSelectedId(null);
    setDossierOpen(false);
    flyTo({ kind: 'world' });
  }, [flyTo]);

  const selectedCase = useMemo(() => {
    if (!manifest || !selectedId) return null;
    return manifest.cases.find((c) => c.case_id === selectedId && !c.confounder) ?? null;
  }, [manifest, selectedId]);

  const epochCount = selectedCase?.epochs?.length ?? 0;
  const epochA = selectedCase ? epochAByCase[selectedCase.case_id] ?? 0 : 0;
  const epochB = selectedCase ? epochBByCase[selectedCase.case_id] ?? Math.max(0, epochCount - 1) : 0;
  const setEpochA = useCallback(
    (i: number) => {
      if (selectedCase) setEpochAByCase((m) => ({ ...m, [selectedCase.case_id]: i }));
    },
    [selectedCase],
  );
  const setEpochB = useCallback(
    (i: number) => {
      if (selectedCase) setEpochBByCase((m) => ({ ...m, [selectedCase.case_id]: i }));
      setPlaying(false);
    },
    [selectedCase],
  );

  // ▶ PLAY TIMELAPSE — cycles the AFTER epoch, swapping the live drape.
  useEffect(() => {
    if (!playing || !selectedCase || epochCount < 2) return;
    const timer = window.setInterval(() => {
      setEpochBByCase((m) => {
        const cur = m[selectedCase.case_id] ?? epochCount - 1;
        return { ...m, [selectedCase.case_id]: (cur + 1) % epochCount };
      });
    }, 1400);
    return () => window.clearInterval(timer);
  }, [playing, selectedCase, epochCount]);

  const verifiedCount = manifest ? manifest.cases.filter((c) => !c.confounder).length : 0;
  const booted = feed !== null && mapReady;

  const openCaseLightbox = useCallback(
    (c: ManifestCase, index = 0) => {
      const frames = framesFromChips(c.epochChips ?? [], c.case_id).length
        ? framesFromChips(c.epochChips ?? [], c.case_id)
        : c.audit.panels
            .filter((p) => p)
            .map((p, i) => ({
              tag: `P${i}`,
              sensor: 'SAR' as const,
              path: p,
              date: '',
              caption: `${c.case_id} · panel ${i + 1}`,
            }));
      if (frames.length) setLightbox({ frames, index, caseId: c.case_id });
    },
    [],
  );

  return (
    <div className="app-root">
      <BootSplash done={booted} />
      {manifest ? (
        <div className="workspace">
          <TopCommandBar
            view={view}
            onView={setView}
            mapMode={mapMode}
            onMapMode={setMapMode}
            verifiedCount={verifiedCount}
          />
          <BottomTabs view={view} onView={setView} />

          {view === 'map' && (
            <div className="ws-grid" data-testid="ws-grid">
              <div className={`ws-dock${navOpen ? ' is-open' : ''}`}>
                <SectorPills sectors={manifest.sectors} activeId={activeSector} onSelect={handleSectorSelect} />
                <TargetNavigator
                  manifest={manifest}
                  selectedId={selectedId}
                  onSelect={(c) => {
                    handleSelectCase(c);
                    setDossierOpen(false);
                  }}
                  open={navOpen}
                  onToggle={setNavOpen}
                />
                <div className="dock-tools">
                  <ControlCluster
                    xrayActive={false}
                    onToggleXray={() => undefined}
                    confounderCount={manifest.confounders.length}
                    showConfounders={showConfounders}
                    onToggleConfounders={() => setShowConfounders((v) => !v)}
                    onResetView={handleResetView}
                  />
                  <Legend />
                </div>
              </div>
              <div className="ws-center">
                <MapWorkstation
                  manifest={manifest}
                  cameraCmd={cameraCmd}
                  selectedCase={selectedCase}
                  showConfounders={showConfounders}
                  mapMode={mapMode}
                  onCaseClick={handleCaseClick}
                  onMapReady={handleMapReady}
                  epochA={epochA}
                  epochB={epochB}
                  dossierOpen={dossierOpen}
                  onOpenDossier={() => setDossierOpen(true)}
                />
                <Filmstrip
                  caseFile={selectedCase}
                  pinA={epochA}
                  pinB={epochB}
                  playing={playing}
                  onPinA={setEpochA}
                  onPinB={setEpochB}
                  onPlayToggle={() => setPlaying((p) => !p)}
                />
                <CaseDrawer
                  caseFile={dossierOpen ? selectedCase : null}
                  sectorName={selectedCase ? sectorNameOf(manifest, selectedCase.sector_id) : null}
                  onClose={() => setDossierOpen(false)}
                  onOpenLightbox={(c: ManifestCase, idx?: number) => openCaseLightbox(c, idx)}
                />
              </div>
            </div>
          )}

          {view === 'evidence' && (
            <div className="view-wrap">
              <EvidenceGallery
                manifest={manifest}
                onFlyToCase={(caseId) => {
                  const c = manifest.cases.find((x) => x.case_id === caseId);
                  if (c) handleSelectCase(c);
                }}
                onOpenLightbox={(c: ManifestCase, idx?: number) => openCaseLightbox(c, idx)}
              />
            </div>
          )}

          {view === 'telemetry' && (
            <div className="view-wrap">
              <SwarmAudit
                telemetryFeed={teleFeed}
                manifest={manifest}
                onFlyToCase={handleSelectCase}
                onOpenLightbox={({ caseId }) => {
                  const c = manifest.cases.find((x) => x.case_id === caseId);
                  if (c) openCaseLightbox(c, 0);
                }}
              />
            </div>
          )}
        </div>
      ) : feed ? (
        <AwaitingIntel error={feed.error} onRetry={loadFeed} />
      ) : null}
      {lightbox && (
        <Lightbox
          frames={lightbox.frames}
          index={lightbox.index}
          onIndex={(i) => setLightbox((lb) => (lb ? { ...lb, index: i } : lb))}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
}
