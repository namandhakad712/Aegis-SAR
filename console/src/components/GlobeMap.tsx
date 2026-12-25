import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { Map as MLMap } from 'maplibre-gl';
import { BeaconsLayer } from '../lib/beacons-layer';
import { baseStyle, sarOverlaysForCase, WORLD_VIEW, type SarOverlay } from '../lib/mapStyle';
import { gsapFlyTo, killFlight, type CameraCmd } from '../lib/camera';
import { setDebugHooks, clearDebugHooks } from '../lib/debug';
import { clamp } from '../lib/util';
import { confidenceColor, type Manifest, type ManifestCase } from '../lib/manifest';

type MapLibreModule = typeof import('maplibre-gl');

interface BeaconInput {
  id: string;
  lng: number;
  lat: number;
  areaM2: number;
  color: string;
  muted: boolean;
}

export interface GlobeMapProps {
  manifest: Manifest | null;
  cameraCmd: CameraCmd;
  selectedCase: ManifestCase | null;
  showConfounders: boolean;
  xrayActive: boolean;
  playing: boolean;
  onCaseClick: (caseId: string | null) => void;
  onMapReady: () => void;
}

const MAX_PITCH = 75;

/** DEV-only trace line — production paths stay console-free (Constitution Law 3 hygiene). */
function devLog(msg: string, detail?: unknown): void {
  if (import.meta.env.DEV) console.debug(`[aegis] ${msg}`, detail ?? '');
}

/**
 * Resolve the maplibre-gl UMD global (loaded via <script> in index.html).
 * Waits for the script's load event when still in flight; fails honestly
 * with a visible error if the CDN tag is missing. Type-only imports above
 * are erased at build time, so this global is the ONLY runtime source.
 */
function loadMapLibreGlobal(): Promise<MapLibreModule> {
  return new Promise((resolve, reject) => {
    const w = window as unknown as { maplibregl?: MapLibreModule };
    if (w.maplibregl) return resolve(w.maplibregl);
    const s = document.querySelector<HTMLScriptElement>('script[data-maplibre]');
    if (!s) return reject(new Error('maplibre UMD script tag missing'));
    s.addEventListener('load', () => {
      if (w.maplibregl) resolve(w.maplibregl);
      else reject(new Error('maplibre UMD loaded but global missing'));
    });
    s.addEventListener('error', () => reject(new Error('maplibre UMD script failed to load')));
  });
}

export default function GlobeMap({
  manifest,
  cameraCmd,
  selectedCase,
  showConfounders,
  xrayActive,
  playing,
  onCaseClick,
  onMapReady,
}: GlobeMapProps) {
  const primaryRef = useRef<HTMLDivElement | null>(null);
  const sarContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MLMap | null>(null);
  const sarMapRef = useRef<MLMap | null>(null);
  const moduleRef = useRef<MapLibreModule | null>(null);
  const layerRef = useRef<BeaconsLayer | null>(null);
  const sarOverlaysRef = useRef<SarOverlay[]>([]);
  const readyRef = useRef(false);
  const draggingRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [lensPos, setLensPos] = useState(50);
  const onCaseClickRef = useRef(onCaseClick);
  onCaseClickRef.current = onCaseClick;

  function removeSarLayers(): void {
    const map = mapRef.current;
    if (!map) return;
    for (const o of sarOverlaysRef.current) {
      try {
        if (map.getLayer(o.layerId)) map.removeLayer(o.layerId);
      } catch {
        // layer already detached
      }
      try {
        if (map.getSource(o.sourceId)) map.removeSource(o.sourceId);
      } catch {
        // source already detached
      }
    }
    sarOverlaysRef.current = [];
  }

  function applySarLayers(): void {
    const map = mapRef.current;
    if (!map) return;
    removeSarLayers();
    const casesForOverlay = selectedCase
      ? [selectedCase]
      : (manifest?.cases.filter((c) => !c.confounder) ?? []);
    const overlays = casesForOverlay.flatMap((c) => sarOverlaysForCase(c));
    for (const o of overlays) {
      try {
        map.addSource(o.sourceId, { type: 'image', url: o.url, coordinates: o.coordinates });
        map.addLayer({
          id: o.layerId,
          type: 'raster',
          source: o.sourceId,
          paint: { 'raster-opacity': o.opacity, 'raster-fade-duration': 0 },
        });
        sarOverlaysRef.current.push(o);
      } catch (err) {
        devLog('sar overlay skipped:', err instanceof Error ? err.message : err);
      }
    }
  }

  async function ensureSarMap(): Promise<void> {
    const a = mapRef.current;
    const maplibregl = moduleRef.current;
    const container = sarContainerRef.current;
    if (!a || !maplibregl || !container) return;
    if (!sarMapRef.current) {
      const b = new maplibregl.Map({
        container,
        style: baseStyle(),
        center: a.getCenter(),
        zoom: a.getZoom(),
        pitch: a.getPitch(),
        bearing: a.getBearing(),
        interactive: false,
        attributionControl: false,
        fadeDuration: 0,
      });
      b.on('style.load', () => {
        const patchable = b as unknown as { setProjection?: (p: { type: string }) => void };
        patchable.setProjection?.({ type: 'globe' });
      });
      b.on('error', () => {
        devLog('sar map event: non-fatal');
      });
      const sync = () => {
        const bb = sarMapRef.current;
        if (!bb) return;
        bb.jumpTo({
          center: a.getCenter(),
          zoom: a.getZoom(),
          pitch: a.getPitch(),
          bearing: a.getBearing(),
        });
      };
      a.on('move', sync);
      sarMapRef.current = b;
    }
    sarMapRef.current.jumpTo({
      center: a.getCenter(),
      zoom: a.getZoom(),
      pitch: a.getPitch(),
      bearing: a.getBearing(),
    });
  }

  // ---- primary globe boot (maplibre-gl loaded lazily) -----------------------
  useEffect(() => {
    let disposed = false;
    let map: MLMap | null = null;
    void (async () => {
      // UMD global loader: maplibre-gl ships as a UMD bundle (no ESM variant
      // on CDN), loaded via <script> in index.html. This resolves the global
      // and waits for the script's load event if it is still in flight.
      const maplibregl = await loadMapLibreGlobal();
      if (disposed || !primaryRef.current) return;
      moduleRef.current = maplibregl;
      map = new maplibregl.Map({
        container: primaryRef.current,
        style: baseStyle(),
        center: [WORLD_VIEW.lng, WORLD_VIEW.lat],
        zoom: 1.05,
        pitch: 0,
        bearing: 0,
        maxPitch: MAX_PITCH,
        attributionControl: false,
        fadeDuration: 0,
      });
      mapRef.current = map;
      map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
      map.on('style.load', () => {
        const m = mapRef.current;
        if (!m) return;
        const patchable = m as unknown as {
          setProjection?: (p: { type: string }) => void;
          setSky?: (s: Record<string, unknown>) => void;
        };
        patchable.setProjection?.({ type: 'globe' });
        patchable.setSky?.({
          'sky-color': '#04060c',
          'horizon-color': '#0a1626',
          'fog-color': '#04060a',
          'fog-ground-blend': 0.55,
          'horizon-fog-blend': 0.5,
          'sky-horizon-blend': 0.85,
          'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.75, 8, 0.35, 12, 0.15],
        });
      });
      map.on('error', (e) => {
        const msg = (e as { error?: { message?: string } })?.error?.message;
        devLog('map event:', msg ?? 'non-fatal');
      });

      const layer = new BeaconsLayer();
      layerRef.current = layer;

      map.on('load', () => {
        if (disposed || !mapRef.current) return;
        mapRef.current.addLayer(layer);
        readyRef.current = true;
        setReady(true);
        onMapReady();
      });
      map.on('click', (e) => {
        const hit = layerRef.current?.pick(e.point.x, e.point.y) ?? null;
        onCaseClickRef.current(hit);
      });
      map.on('mousemove', (e) => {
        const canvas = mapRef.current?.getCanvas();
        if (!canvas) return;
        const hit = layerRef.current?.pick(e.point.x, e.point.y) ?? null;
        canvas.style.cursor = hit ? 'pointer' : '';
      });
      map.on('mousedown', killFlight);
      map.on('touchstart', killFlight);
      map.on('wheel', killFlight);

      setDebugHooks({
        __AEGIS_MAP_PROJECT__: (lng, lat) =>
          mapRef.current?.project([lng, lat]) ?? { x: -1, y: -1 },
        __AEGIS_FOCUS__: async (lng, lat) => {
          const m = mapRef.current;
          if (!m) return;
          // Kill any in-flight GSAP boot/sector tween first — otherwise the
          // tween keeps overriding the jump every frame and the focus is lost.
          killFlight();
          m.jumpTo({
            center: [lng, lat],
            zoom: 13.2,
            pitch: 60,
            bearing: m.getBearing(),
          });
          await new Promise<void>((resolveIdle) => {
            const timer = window.setTimeout(resolveIdle, 2500);
            m.once('idle', () => {
              window.clearTimeout(timer);
              resolveIdle();
            });
          });
        },
        __AEGIS_PICK_READY__: () => layerRef.current?.hasPicks() ?? false,
        __AEGIS_PICK__: (x: number, y: number) => layerRef.current?.pick(x, y) ?? null,
        __AEGIS_LAYER__: () => layerRef.current,
      });
    })();
    return () => {
      disposed = true;
      clearDebugHooks();
      killFlight();
      map?.remove();
      sarMapRef.current?.remove();
      sarMapRef.current = null;
      mapRef.current = null;
      layerRef.current = null;
    };
  }, [onMapReady]);

  // ---- beacon feed (manifest values only) -----------------------------------
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer || !manifest) return;
    const alerts: BeaconInput[] = manifest.cases
      .filter((c) => !c.confounder)
      .map((c) => ({
        id: c.case_id,
        lng: c.center[0],
        lat: c.center[1],
        areaM2: c.area_m2,
        color: confidenceColor(c.confidence),
        muted: false,
      }));
    const confs: BeaconInput[] = manifest.confounders.map((cf) => ({
      id: cf.case_id,
      lng: cf.center[0],
      lat: cf.center[1],
      areaM2: cf.area_m2,
      color: confidenceColor('LOW'),
      muted: true,
    }));
    layer.setData(alerts, confs, showConfounders);
  }, [manifest, showConfounders, ready]);

  // ---- GSAP camera commands --------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const t = cameraCmd.target;
    if (t.kind === 'world') {
      void gsapFlyTo(map, {
        lng: WORLD_VIEW.lng,
        lat: WORLD_VIEW.lat,
        zoom: WORLD_VIEW.zoom,
        pitch: WORLD_VIEW.pitch,
        bearing: WORLD_VIEW.bearing,
        duration: 2.4,
      });
    } else if (t.kind === 'sector') {
      void gsapFlyTo(map, {
        lng: t.sector.center[0],
        lat: t.sector.center[1],
        zoom: t.sector.zoom,
        pitch: clamp(t.sector.pitch, 0, MAX_PITCH),
        bearing: t.sector.bearing,
        duration: 2.6,
      });
    } else {
      void gsapFlyTo(map, {
        lng: t.c.center[0],
        lat: t.c.center[1],
        zoom: Math.max(13.2, map.getZoom()),
        pitch: 60,
        bearing: map.getBearing(),
        duration: 2.8,
      });
    }
  }, [cameraCmd, ready]);

  // ---- 4D scrubber pulse ------------------------------------------------------
  useEffect(() => {
    layerRef.current?.setPulse(playing);
  }, [playing, ready]);

  // ---- X-Ray lens --------------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (!xrayActive) {
      removeSarLayers();
      return;
    }
    applySarLayers();
    void ensureSarMap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [xrayActive, ready, manifest, selectedCase]);

  function onDividerPointerDown(e: ReactPointerEvent<HTMLDivElement>): void {
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;
  }

  function onDividerPointerMove(e: ReactPointerEvent<HTMLDivElement>): void {
    if (!draggingRef.current) return;
    setLensPos(clamp((e.clientX / window.innerWidth) * 100, 5, 95));
  }

  function onDividerPointerUp(e: ReactPointerEvent<HTMLDivElement>): void {
    draggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // pointer already released
    }
  }

  function onDividerKeyDown(e: ReactKeyboardEvent<HTMLDivElement>): void {
    if (e.key === 'ArrowLeft') setLensPos((p) => clamp(p - 3, 5, 95));
    if (e.key === 'ArrowRight') setLensPos((p) => clamp(p + 3, 5, 95));
  }

  return (
    <>
      <div className={`map-wrap map-primary${xrayActive ? ' is-xray' : ''}`} data-testid="globe-primary">
        <div className="map-container" ref={primaryRef} />
        {xrayActive && <div className="xray-tint" aria-hidden="true" />}
      </div>
      <div
        className={`map-wrap map-compare${xrayActive ? ' is-active' : ''}`}
        style={{
          clipPath: xrayActive ? `inset(0 ${100 - lensPos}% 0 0)` : 'inset(0 100% 0 0)',
        }}
        aria-hidden={!xrayActive}
      >
        <div className="map-container" ref={sarContainerRef} />
      </div>
      {xrayActive && (
        <div
          className="xray-divider"
          data-testid="xray-divider"
          role="slider"
          aria-label="X-Ray lens divider position"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(lensPos)}
          style={{ left: `${lensPos}%` }}
          tabIndex={0}
          onPointerDown={onDividerPointerDown}
          onPointerMove={onDividerPointerMove}
          onPointerUp={onDividerPointerUp}
          onPointerCancel={onDividerPointerUp}
          onKeyDown={onDividerKeyDown}
        >
          <div className="xray-line" />
          <div className="xray-grip" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M5 2 L1.5 7 L5 12" />
              <path d="M9 2 L12.5 7 L9 12" />
            </svg>
          </div>
          <div className="xray-tag is-left">OPTICAL</div>
          <div className="xray-tag is-right">SAR X-RAY</div>
        </div>
      )}
    </>
  );
}
