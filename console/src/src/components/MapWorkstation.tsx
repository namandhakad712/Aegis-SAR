import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Map as MLMap, RasterLayerSpecification } from 'maplibre-gl';
import { BeaconsLayer } from '../lib/beacons-layer';
import { baseStyle, ESRI_ATTRIBUTION, TERRAIN_EXAGGERATION } from '../lib/mapStyle';
import { gsapFlyTo, killFlight, type CameraCmd, type CameraTarget } from '../lib/camera';
import { setDebugHooks, clearDebugHooks } from '../lib/debug';
import { clamp } from '../lib/util';
import { confidenceColor, type Manifest, type ManifestCase } from '../lib/manifest';
import type { MapMode } from './TopCommandBar';

type MapLibreModule = typeof import('maplibre-gl');

export type SensorMode = 'optical' | 'sar' | 'sar-delta' | 'basemap';

interface BeaconInput {
  id: string;
  lng: number;
  lat: number;
  areaM2: number;
  color: string;
  muted: boolean;
}

export interface MapWorkstationProps {
  manifest: Manifest | null;
  cameraCmd: CameraCmd;
  selectedCase: ManifestCase | null;
  showConfounders: boolean;
  playing: boolean;
  mapMode: MapMode;
  onMapModeChange: (m: MapMode) => void;
  onCaseClick: (caseId: string | null) => void;
  onMapReady: () => void;
  /** v7: epoch index into selectedCase.epochs for the live drape swap. */
  epochIdx: number;
  onEpochIdx: (i: number) => void;
}

const MAX_PITCH = 75;
const INDIA_VIEW = { lng: 80.5, lat: 25.5, zoom: 4.2 } as const;
const CURTAIN_LAYER = 'aegis-curtain-raster';

const SENSOR_LABELS: Record<SensorMode, string> = {
  optical: 'OPTICAL (S2 10m)',
  sar: 'RADAR (SAR 10m)',
  'sar-delta': 'SAR + Δ HEATMAP',
  basemap: 'BASEMAP ONLY',
};

/** DEV-only trace line — production paths stay console-free (Law 3 hygiene). */
function devLog(msg: string, detail?: unknown): void {
  if (import.meta.env.DEV) console.debug(`[aegis] ${msg}`, detail ?? '');
}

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

export default function MapWorkstation({
  manifest,
  cameraCmd,
  selectedCase,
  showConfounders,
  playing,
  mapMode,
  onCaseClick,
  onMapReady,
  epochIdx,
  onEpochIdx,
}: MapWorkstationProps) {
  const primaryRef = useRef<HTMLDivElement | null>(null);
  const curtainRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MLMap | null>(null);
  const moduleRef = useRef<MapLibreModule | null>(null);
  const layerRef = useRef<BeaconsLayer | null>(null);
  const readyRef = useRef(false);
  const draggingRef = useRef(false);
  const onCaseClickRef = useRef(onCaseClick);
  const [ready, setReady] = useState(false);
  const [curtainPos, setCurtainPos] = useState(50);
  const [sensor, setSensor] = useState<SensorMode>('sar');
  const [opacity, setOpacity] = useState(90);
  const [hasDrapes, setHasDrapes] = useState(false);
  onCaseClickRef.current = onCaseClick;

  // ---- primary map boot: INDIA frame, mode-driven projection --------------
  useEffect(() => {
    let disposed = false;
    let map: MLMap | null = null;
    void (async () => {
      const maplibregl = await loadMapLibreGlobal();
      if (disposed || !primaryRef.current) return;
      moduleRef.current = maplibregl;
      map = new maplibregl.Map({
        container: primaryRef.current,
        style: baseStyle(),
        center: [INDIA_VIEW.lng, INDIA_VIEW.lat],
        zoom: INDIA_VIEW.zoom,
        pitch: 0,
        bearing: 0,
        maxPitch: MAX_PITCH,
        attributionControl: false,
        fadeDuration: 0,
      });
      mapRef.current = map;
      map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
      map.on('error', (e) => {
        const msg = (e as { error?: { message?: string } })?.error?.message;
        devLog('map event:', msg ?? 'non-fatal');
      });

      const layer = new BeaconsLayer();
      layerRef.current = layer;
      const publishCenter = (): void => {
        const el = primaryRef.current;
        const c = map?.getCenter();
        if (!el || !c) return;
        el.dataset.aegisCenterLng = c.lng.toFixed(4);
        el.dataset.aegisCenterLat = c.lat.toFixed(4);
        el.dataset.aegisZoom = String(map!.getZoom().toFixed(2));
      };
      map.on('moveend', publishCenter);
      map.on('load', () => {
        if (disposed || !mapRef.current) return;
        mapRef.current.addLayer(layer);
        readyRef.current = true;
        setReady(true);
        onMapReady();
        publishCenter();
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
        __AEGIS_MAP_PROJECT__: (lng, lat) => mapRef.current?.project([lng, lat]) ?? { x: -1, y: -1 },
        __AEGIS_FOCUS__: async (lng, lat) => {
          const m = mapRef.current;
          if (!m) return;
          killFlight();
          m.jumpTo({ center: [lng, lat], zoom: 13.2, pitch: mapModeRef.current === '2d' ? 0 : 60, bearing: m.getBearing() });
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
        __AEGIS_CENTER__: () => {
          const c = mapRef.current?.getCenter();
          return c ? { lng: c.lng, lat: c.lat, zoom: mapRef.current!.getZoom() } : null;
        },
      });
    })();
    return () => {
      disposed = true;
      clearDebugHooks();
      killFlight();
      map?.remove();
      mapRef.current = null;
      layerRef.current = null;
      readyRef.current = false;
    };
  }, [onMapReady]);

  const mapModeRef = useRef(mapMode);
  mapModeRef.current = mapMode;

  // ---- projection mode switch (2D / TERRAIN / GLOBE) ------------------------
  useEffect(() => {
    const m = mapRef.current;
    const maplibregl = moduleRef.current;
    if (!m || !maplibregl || !ready) return;
    const patchable = m as unknown as {
      setProjection?: (p: { type: string }) => void;
      setSky?: (s: Record<string, unknown>) => void;
      setTerrain?: (t: { source: string; exaggeration: number } | null) => void;
    };
    if (mapMode === 'globe') {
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
      patchable.setTerrain?.({ source: 'aegis-terrain', exaggeration: TERRAIN_EXAGGERATION });
      m.easeTo({ pitch: 30, duration: 600 });
    } else if (mapMode === 'terrain') {
      patchable.setProjection?.({ type: 'mercator' });
      patchable.setSky?.({});
      patchable.setTerrain?.({ source: 'aegis-terrain', exaggeration: TERRAIN_EXAGGERATION });
      m.easeTo({ pitch: 58, duration: 600 });
    } else {
      patchable.setProjection?.({ type: 'mercator' });
      patchable.setSky?.({});
      patchable.setTerrain?.(null);
      m.easeTo({ pitch: 0, duration: 600 });
    }
  }, [mapMode, ready]);

  // ---- beacon feed ----------------------------------------------------------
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

  // ---- GSAP camera commands ---------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const t = cameraCmd.target;
    const pitchFor = (t: CameraTarget): number => (mapModeRef.current === '2d' ? 0 : t.kind === 'case' ? 55 : 45);
    if (t.kind === 'world') {
      void gsapFlyTo(map, {
        lng: INDIA_VIEW.lng,
        lat: INDIA_VIEW.lat,
        zoom: INDIA_VIEW.zoom,
        pitch: mapModeRef.current === '2d' ? 0 : 30,
        bearing: 0,
        duration: 2.4,
      });
    } else if (t.kind === 'sector') {
      void gsapFlyTo(map, {
        lng: t.sector.center[0],
        lat: t.sector.center[1],
        zoom: t.sector.zoom,
        pitch: pitchFor(t),
        bearing: t.sector.bearing,
        duration: 2.6,
      });
    } else {
      void gsapFlyTo(map, {
        lng: t.c.center[0],
        lat: t.c.center[1],
        zoom: Math.max(14.5, map.getZoom()),
        pitch: pitchFor(t),
        bearing: map.getBearing(),
        duration: 2.8,
      });
    }
  }, [cameraCmd, ready]);

  useEffect(() => {
    layerRef.current?.setPulse(playing);
  }, [playing, ready]);

  // ---- v7 LIVE DRAPES: georeferenced T0/T1 + Δ onto the map -----------------
  const drapes = selectedCase?.drapes;

  const removeDrapeLayers = useCallback((): void => {
    const map = mapRef.current;
    if (!map) return;
    for (const id of [CURTAIN_LAYER, 'aegis-delta-layer', 'aegis-case-ring']) {
      try {
        if (map.getLayer(id)) map.removeLayer(id);
      } catch {
        /* detached */
      }
    }
    for (const id of ['aegis-curtain-src', 'aegis-delta-src', 'aegis-case-ring-src']) {
      try {
        if (map.getSource(id)) map.removeSource(id);
      } catch {
        /* detached */
      }
    }
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    removeDrapeLayers();
    if (!drapes || !selectedCase) {
      setHasDrapes(false);
      return;
    }
    const [w, s, e, n] = drapes.bounds;
    const coords: [[number, number], [number, number], [number, number], [number, number]] = [
      [w, n],
      [e, n],
      [e, s],
      [w, s],
    ];
    const epoch = selectedCase.epochs?.[Math.min(epochIdx, (selectedCase.epochs?.length ?? 1) - 1)];
    const beforeUrl = sensor === 'optical' ? drapes.opt_t0 : drapes.sar_t0;
    const afterUrl = epoch && epoch.tag !== 'T0' ? (sensor === 'optical' ? drapes.opt_t1 : drapes.sar_t1) : beforeUrl;
    const showCurtain = beforeUrl && afterUrl && beforeUrl !== afterUrl;
    try {
      if (showCurtain && afterUrl) {
        map.addSource('aegis-curtain-src', { type: 'image', url: afterUrl, coordinates: coords });
        map.addLayer(
          {
            id: CURTAIN_LAYER,
            type: 'raster',
            source: 'aegis-curtain-src',
            paint: { 'raster-opacity': opacity / 100, 'raster-fade-duration': 0 },
          },
          'aegis-beacons-3d',
        );
      } else if (beforeUrl) {
        map.addSource('aegis-curtain-src', { type: 'image', url: beforeUrl, coordinates: coords });
        map.addLayer(
          {
            id: CURTAIN_LAYER,
            type: 'raster',
            source: 'aegis-curtain-src',
            paint: { 'raster-opacity': opacity / 100, 'raster-fade-duration': 0 },
          },
          'aegis-beacons-3d',
        );
      }
      if (sensor === 'sar-delta' && drapes.delta) {
        map.addSource('aegis-delta-src', { type: 'image', url: drapes.delta, coordinates: coords });
        map.addLayer(
          {
            id: 'aegis-delta-layer',
            type: 'raster',
            source: 'aegis-delta-src',
            paint: { 'raster-opacity': 0.9, 'raster-fade-duration': 0 },
          },
          'aegis-beacons-3d',
        );
      }
      if (sensor !== 'basemap') {
        map.addSource('aegis-case-ring-src', {
          type: 'geojson',
          data: {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates: [
                [w, n],
                [e, n],
                [e, s],
                [w, s],
                [w, n],
              ],
            },
          },
        });
        map.addLayer({
          id: 'aegis-case-ring',
          type: 'line',
          source: 'aegis-case-ring-src',
          paint: {
            'line-color': '#ffb020',
            'line-width': 2.2,
            'line-opacity': 0.9,
          },
        });
      }
      setHasDrapes(true);
    } catch (err) {
      devLog('drape layer skipped:', err instanceof Error ? err.message : err);
      setHasDrapes(false);
    }
  }, [drapes, selectedCase, sensor, opacity, epochIdx, ready, removeDrapeLayers]);

  // curtain clip: LEFT of the divider shows T0, RIGHT shows T1 ----------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !hasDrapes) return;
    const l = map.getLayer(CURTAIN_LAYER) as (RasterLayerSpecification & { paint: Record<string, unknown> }) | undefined;
    if (!l) return;
    try {
      map.setPaintProperty(CURTAIN_LAYER, 'raster-opacity', opacity / 100);
    } catch {
      /* layer mid-swap */
    }
  }, [opacity, hasDrapes, ready]);

  // ---- curtain drag (pointer events cover mouse + touch) --------------------
  // Drag state lives on document-level listeners started by pointerdown on
  // the divider: robust under real mouse, touch, AND synthetic test events
  // (setPointerCapture alone swallows dispatched pointermove in automation).
  const beginDrag = useCallback((e: ReactPointerEvent<HTMLDivElement>): void => {
    draggingRef.current = true;
    const move = (ev: PointerEvent): void => {
      if (!draggingRef.current) return;
      const parent = curtainRef.current?.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      setCurtainPos(clamp(((ev.clientX - rect.left) / rect.width) * 100, 2, 98));
    };
    const end = (): void => {
      draggingRef.current = false;
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', end);
      document.removeEventListener('pointercancel', end);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
    const parent = curtainRef.current?.parentElement;
    if (parent) {
      const rect = parent.getBoundingClientRect();
      setCurtainPos(clamp(((e.clientX - rect.left) / rect.width) * 100, 2, 98));
    }
  }, []);

  const epochs = selectedCase?.epochs ?? [];
  const isCurtain = hasDrapes && sensor !== 'basemap';

  return (
    <div className="map-wrap map-primary" data-testid="globe-primary">
      <div className="map-container" ref={primaryRef} />
      {isCurtain && (
        <div
          className={`curtain-mask${mapMode === 'globe' ? ' is-globe' : ''}`}
          ref={curtainRef}
          style={{ clipPath: `inset(0 ${100 - curtainPos}% 0 0)` }}
          aria-hidden="true"
        >
          {/* T0 full-frame under-mask: a second copy of the same map's imagery
              is impossible; instead the mask carries the T0 drape as a
              position-synced image via CSS (bounds-aligned). */}
          {drapes && (
            <img
              className="curtain-t0"
              src={sensor === 'optical' ? drapes.opt_t0 : drapes.sar_t0}
              alt=""
              draggable={false}
            />
          )}
        </div>
      )}
      {isCurtain && (
        <div
          className="curtain-divider"
          data-testid="curtain-divider"
          role="slider"
          aria-label="Before/After curtain position"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(curtainPos)}
          style={{ left: `${curtainPos}%` }}
          onPointerDown={beginDrag}
        >
          <div className="curtain-line" />
          <div className="curtain-grip" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M5 2 L1.5 7 L5 12" />
              <path d="M9 2 L12.5 7 L9 12" />
            </svg>
          </div>
          <div className="curtain-tag is-left">BEFORE · T0</div>
          <div className="curtain-tag is-right">AFTER · {epochs[epochIdx]?.tag ?? 'T1'}</div>
        </div>
      )}

      {/* v7 sensor HUD */}
      {selectedCase && (
        <div className="sensor-hud" data-testid="sensor-hud">
          <div className="sensor-pills" role="group" aria-label="Sensor mode">
            {(Object.keys(SENSOR_LABELS) as SensorMode[]).map((k) => (
              <button
                key={k}
                className={`sensor-pill mono${sensor === k ? ' is-active' : ''}`}
                data-testid={`sensor-${k}`}
                aria-pressed={sensor === k}
                onClick={() => setSensor(k)}
              >
                {SENSOR_LABELS[k]}
              </button>
            ))}
          </div>
          <label className="opacity-ctl mono">
            OPACITY
            <input
              type="range"
              min={0}
              max={100}
              value={opacity}
              aria-label="Drape opacity"
              data-testid="opacity-slider"
              onChange={(e) => setOpacity(Number(e.target.value))}
            />
            <span>{opacity}%</span>
          </label>
          {epochs.length > 0 && (
            <div className="epoch-bar mono" data-testid="epoch-bar" role="listbox" aria-label="Acquisition epochs">
              {epochs.map((ep, i) => (
                <button
                  key={ep.tag + ep.date}
                  className={`epoch-btn${i === epochIdx ? ' is-active' : ''}`}
                  data-testid={`epoch-${ep.tag}`}
                  role="option"
                  aria-selected={i === epochIdx}
                  onClick={() => onEpochIdx(i)}
                >
                  <b>{ep.tag}</b> {ep.date || ep.utc.slice(0, 10)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <span className="map-attrib mono">{ESRI_ATTRIBUTION}</span>
    </div>
  );
}
