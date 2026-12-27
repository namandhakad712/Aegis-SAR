import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MapWorkstation from './components/MapWorkstation';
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
import TelemetryDashboard from './components/TelemetryDashboard';
import Lightbox, { type LightboxImage } from './components/Lightbox';
import {
  loadManifest,
  sectorNameOf,
  type Manifest,
  type ManifestCase,
  type ManifestLoadResult,
} from './lib/manifest';
import { type CameraCmd, type CameraTarget } from './lib/camera';

/**
 * AEGIS-SAR v7 tactical shell.
 * Fixed 56px TopCommandBar owns the top; every view offsets below it.
 * MAP WORKSTATION boots framed on India with 2D/3D TERRAIN/3D GLOBE modes and
 * live georeferenced Before/After curtains. Feed bad/absent -> honest
 * AWAITING INTEL (Law 2: zero synthetic data).
 */
export default function App() {
  const [feed, setFeed] = useState<ManifestLoadResult | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeSector, setActiveSector] = useState('ALL');
  const [showConfounders, setShowConfounders] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [view, setView] = useState<ConsoleView>('map');
  const [mapMode, setMapMode] = useState<MapMode>('2d');
  const [navOpen, setNavOpen] = useState(true);
  const [epochByCase, setEpochByCase] = useState<Record<string, number>>({});
  const [lightbox, setLightbox] = useState<{ images: LightboxImage[]; index: number } | null>(null);
  const [cameraCmd, setCameraCmd] = useState<CameraCmd>({ seq: 0, target: { kind: 'world' } });
  const seqRef = useRef(0);

  const manifest: Manifest | null = feed?.status === 'ok' ? feed.manifest : null;

  const loadFeed = useCallback(() => {
    setFeed(null);
    setSelectedId(null);
    setActiveSector('ALL');
    setPlaying(false);
    void loadManifest().then(setFeed);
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
        return;
      }
      setSelectedId(picked.case_id);
      flyTo({ kind: 'case', c: picked });
    },
    [manifest, flyTo],
  );

  /** Target Navigator / Gallery fly: switch to map + select + fly + drape. */
  const handleSelectCase = useCallback(
    (c: ManifestCase) => {
      setView('map');
      setSelectedId(c.case_id);
      // Mobile: the open bottom-sheet navigator covers the map HUD (it sat
      // on top of the curtain grip at 375px) — collapse it on selection.
      if (window.innerWidth < 900) setNavOpen(false);
      flyTo({ kind: 'case', c });
    },
    [flyTo],
  );

  const handleSectorSelect = useCallback(
    (id: string) => {
      setActiveSector(id);
      setSelectedId(null);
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
    flyTo({ kind: 'world' });
  }, [flyTo]);

  const selectedCase = useMemo(() => {
    if (!manifest || !selectedId) return null;
    return manifest.cases.find((c) => c.case_id === selectedId && !c.confounder) ?? null;
  }, [manifest, selectedId]);

  const verifiedCount = manifest ? manifest.cases.filter((c) => !c.confounder).length : 0;

  const epochIdx = selectedCase ? epochByCase[selectedCase.case_id] ?? 0 : 0;
  const setEpochIdx = useCallback(
    (i: number) => {
      if (selectedCase) setEpochByCase((m) => ({ ...m, [selectedCase.case_id]: i }));
    },
    [selectedCase],
  );

  const booted = feed !== null && mapReady;

  return (
    <div className="app-root">
      <MapWorkstation
        manifest={manifest}
        cameraCmd={cameraCmd}
        selectedCase={selectedCase}
        showConfounders={showConfounders}
        playing={playing}
        mapMode={mapMode}
        onMapModeChange={setMapMode}
        onCaseClick={handleCaseClick}
        onMapReady={handleMapReady}
        epochIdx={epochIdx}
        onEpochIdx={setEpochIdx}
      />
      <BootSplash done={booted} />
      {manifest ? (
        <>
          <TopCommandBar
            view={view}
            onView={setView}
            mapMode={mapMode}
            onMapMode={setMapMode}
            verifiedCount={verifiedCount}
          />
          <BottomTabs view={view} onView={setView} />
          {view === 'map' && (
            <>
              <SectorPills sectors={manifest.sectors} activeId={activeSector} onSelect={handleSectorSelect} />
              <TargetNavigator
                manifest={manifest}
                selectedId={selectedId}
                onSelect={handleSelectCase}
                open={navOpen}
                onToggle={setNavOpen}
              />
              <Legend />
              <ControlCluster
                xrayActive={false}
                onToggleXray={() => undefined}
                confounderCount={manifest.confounders.length}
                showConfounders={showConfounders}
                onToggleConfounders={() => setShowConfounders((v) => !v)}
                onResetView={handleResetView}
              />
            </>
          )}
          {view === 'evidence' && (
            <EvidenceGallery
              manifest={manifest}
              onFlyToCase={(caseId) => {
                const c = manifest.cases.find((x) => x.case_id === caseId);
                if (c) handleSelectCase(c);
              }}
              onOpenLightbox={setLightbox}
            />
          )}
          {view === 'telemetry' && <TelemetryDashboard onBackToMap={() => setView('map')} />}
          {view === 'map' && (
            <CaseDrawer
              caseFile={selectedCase}
              sectorName={selectedCase ? sectorNameOf(manifest, selectedCase.sector_id) : null}
              onClose={() => setSelectedId(null)}
              onOpenLightbox={setLightbox}
            />
          )}
        </>
      ) : feed ? (
        <AwaitingIntel error={feed.error} onRetry={loadFeed} />
      ) : null}
      {lightbox && (
        <Lightbox
          images={lightbox.images}
          index={lightbox.index}
          onIndex={(i) => setLightbox((lb) => (lb ? { ...lb, index: i } : lb))}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
}
