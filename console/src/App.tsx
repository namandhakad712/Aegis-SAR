import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import GlobeMap from './components/GlobeMap';
import SectorPills from './components/SectorPills';
import TopStatus from './components/TopStatus';
import TimeDock from './components/TimeDock';
import Legend from './components/Legend';
import ControlCluster from './components/ControlCluster';
import AwaitingIntel from './components/AwaitingIntel';
import BootSplash from './components/BootSplash';
import CaseDrawer from './components/CaseDrawer';
import TopNav, { type ConsoleView } from './components/TopNav';
import EvidenceGallery from './components/EvidenceGallery';
import TelemetryDashboard from './components/TelemetryDashboard';
import {
  allTimelineEvents,
  loadManifest,
  sectorNameOf,
  type Manifest,
  type ManifestLoadResult,
} from './lib/manifest';
import { type CameraCmd, type CameraTarget } from './lib/camera';

/**
 * AEGIS-SAR v6 tactical shell — three command views over one warm globe.
 * Boot order: splash -> globe boot -> feed fetch. Feed ok -> Globe HUD +
 * CaseDrawer (globe view), Evidence Gallery, Swarm Telemetry. Feed bad/absent
 * -> honest AWAITING INTEL over the full-bleed globe (no synthetic data — Law 2).
 */
export default function App() {
  const [feed, setFeed] = useState<ManifestLoadResult | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeSector, setActiveSector] = useState('ALL');
  const [showConfounders, setShowConfounders] = useState(false);
  const [xrayActive, setXrayActive] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [epochIdx, setEpochIdx] = useState(0);
  const [view, setView] = useState<ConsoleView>('globe');
  const [cameraCmd, setCameraCmd] = useState<CameraCmd>({ seq: 0, target: { kind: 'world' } });
  const seqRef = useRef(0);

  const manifest: Manifest | null = feed?.status === 'ok' ? feed.manifest : null;

  const loadFeed = useCallback(() => {
    setFeed(null);
    setSelectedId(null);
    setActiveSector('ALL');
    setEpochIdx(0);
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
        // Click on open terrain, or on a rejected confounder (not a case).
        setSelectedId(null);
        return;
      }
      setSelectedId(picked.case_id);
      flyTo({ kind: 'case', c: picked });
    },
    [manifest, flyTo],
  );

  /** Gallery card -> warm globe + selected case + open dossier. */
  const handleFlyFromGallery = useCallback(
    (caseId: string) => {
      setView('globe');
      setSelectedId(caseId);
      const picked = manifest?.cases.find((c) => c.case_id === caseId);
      if (picked) flyTo({ kind: 'case', c: picked });
    },
    [manifest, flyTo],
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
    setXrayActive(false);
    flyTo({ kind: 'world' });
  }, [flyTo]);

  const events = useMemo(() => (manifest ? allTimelineEvents(manifest.cases) : []), [manifest]);

  useEffect(() => {
    if (!playing || events.length === 0) return;
    const timer = window.setInterval(() => {
      setEpochIdx((i) => (i + 1) % events.length);
    }, 2600);
    return () => window.clearInterval(timer);
  }, [playing, events]);

  const selectedCase = useMemo(() => {
    if (!manifest || !selectedId) return null;
    return manifest.cases.find((c) => c.case_id === selectedId && !c.confounder) ?? null;
  }, [manifest, selectedId]);

  const booted = feed !== null && mapReady;

  return (
    <div className="app-root">
      <GlobeMap
        manifest={manifest}
        cameraCmd={cameraCmd}
        selectedCase={selectedCase}
        showConfounders={showConfounders}
        xrayActive={xrayActive}
        playing={playing}
        onCaseClick={handleCaseClick}
        onMapReady={handleMapReady}
      />
      <BootSplash done={booted} />
      {manifest ? (
        <>
          <TopNav view={view} onChange={setView} />
          {view === 'globe' && (
            <>
              <TopStatus manifest={manifest} />
              <SectorPills sectors={manifest.sectors} activeId={activeSector} onSelect={handleSectorSelect} />
              <Legend />
              <ControlCluster
                xrayActive={xrayActive}
                onToggleXray={() => setXrayActive((v) => !v)}
                confounderCount={manifest.confounders.length}
                showConfounders={showConfounders}
                onToggleConfounders={() => setShowConfounders((v) => !v)}
                onResetView={handleResetView}
              />
              <TimeDock
                events={events}
                epochIdx={Math.min(epochIdx, Math.max(events.length - 1, 0))}
                playing={playing}
                onScrub={(i) => {
                  setEpochIdx(i);
                  setPlaying(false);
                }}
                onTogglePlay={() => setPlaying((v) => !v)}
              />
            </>
          )}
          {view === 'evidence' && (
            <EvidenceGallery manifest={manifest} onFlyToCase={handleFlyFromGallery} />
          )}
          {view === 'telemetry' && <TelemetryDashboard onBackToGlobe={() => setView('globe')} />}
          {view === 'globe' && (
            <CaseDrawer
              caseFile={selectedCase}
              sectorName={selectedCase ? sectorNameOf(manifest, selectedCase.sector_id) : null}
              onClose={() => setSelectedId(null)}
            />
          )}
        </>
      ) : feed ? (
        <AwaitingIntel error={feed.error} onRetry={loadFeed} />
      ) : null}
    </div>
  );
}
