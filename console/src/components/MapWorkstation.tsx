import { useCallback, useEffect, useRef, useState } from 'react';
import type { Map as MLMap } from 'maplibre-gl';
import { BeaconsLayer } from '../lib/beacons-layer';
import { baseStyle, ESRI_ATTRIBUTION, TERRAIN_EXAGGERATION } from '../lib/mapStyle';
import { gsapFlyTo, killFlight, type CameraCmd, type CameraTarget } from '../lib/camera';
import { setDebugHooks, clearDebugHooks } from '../lib/debug';
import { clamp } from '../lib/util';
import { confidenceColor, type Manifest, type ManifestCase } from '../lib/manifest';
import type { MapMode } from './TopCommandBar';

type MapLibreModule = typeof import('maplibre-gl');

export type SensorMode = 'optical' | 'sar' | 'xray' | 'basemap';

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
  mapMode: MapMode;
  onCaseClick: (caseId: string | null) => void;
  onMapReady: () => void;
  /** Pinned BEFORE epoch index (A) and AFTER epoch index (B). */
  epochA: number;
  epochB: number;
  dossierOpen: boolean;
  onOpenDossier: () => void;
}

const MAX_PITCH = 75;
const INDIA_VIEW = { lng: 80.5, lat: 25.5, zoom: 4.3 } as const;

const SENSOR_LABELS: Record<SensorMode, string> = {
  optical: 'OPTICAL S2',
  sar: 'RADAR 10m',
  xray: 'X-RAY Δ',
  basemap: 'BASEMAP',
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

/**
 * v8 COMMAND MAP — CSS-Grid docked cell, NOTHING floats over the drag track.
 * The Before/After curtain is a NATIVE `<input type="range">` (mouse, touch,
 * keyboard and Playwright all drive it deterministically — zero
 * pointer-capture races; this is the permanent GATE4 fix). Two synchronized
 * maplibre instances; the AFTER instance's container is CSS-clipped by the
 * range value.
 */
export default function MapWorkstation({
  manifest,
  cameraCmd,
  selectedCase,
  showConfounders,
  mapMode,
  onCaseClick,
  onMapReady,
  epochA,
  epochB,
  dossierOpen,
  onOpenDossier,
}: MapWorkstationProps) {
  const beforeRef = useRef<HTMLDivElement | null>(null);
  const afterWrapRef = useRef<HTMLDivElement | null>(null);
  const beforeMapRef = useRef<MLMap | null>(null);
  const afterMapRef = useRef<MLMap | null>(null);
  const moduleRef = useRef<MapLibreModule | null>(null);
  const layerRef = useRef<BeaconsLayer | null>(null);
  const readyRef = useRef(false);
  const onCaseClickRef = useRef(onCaseClick);
  const [ready, setReady] = useState(false);
  const [curtainPos, setCurtainPos] = useState(50);
  const [sensor, setSensor] = useState<SensorMode>('sar');
  const [opacity, setOpacity] = useState(90);
  onCaseClickRef.current = onCaseClick;

  // ---- boot: BEFORE map (interactive) + AFTER map (clipped visual) --------
  useEffect(() => {
    let disposed = false;
    let bmap: MLMap | null = null;
    void (async () => {
      const maplibregl = await loadMapLibreGlobal();
      if (disposed || !beforeRef.current || !afterWrapRef.current) return;
      moduleRef.current = maplibregl;
      const bm: MLMap = new maplibregl.Map({
        container: beforeRef.current,
        style: baseStyle(),
        center: [INDIA_VIEW.lng, INDIA_VIEW.lat],
        zoom: INDIA_VIEW.zoom,
        pitch: 0,
        bearing: 0,
        maxPitch: MAX_PITCH,
        attributionControl: false,
        fadeDuration: 0,
      });
      bmap = bm;
      beforeMapRef.current = bm;
      bm.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
      bm.on('error', () => devLog('before map event: non-fatal'));

      const amap = new maplibregl.Map({
        container: afterWrapRef.current.firstElementChild as HTMLDivElement,
        style: baseStyle(),
        center: [INDIA_VIEW.lng, INDIA_VIEW.lat],
        zoom: INDIA_VIEW.zoom,
        pitch: 0,
        bearing: 0,
        maxPitch: MAX_PITCH,
        interactive: false,
        attributionControl: false,
        fadeDuration: 0,
      });
      afterMapRef.current = amap;
      amap.on('error', () => devLog('after map event: non-fatal'));
      bm.on('move', () => {
        const a = afterMapRef.current;
        if (!a) return;
        a.jumpTo({ center: bm.getCenter(), zoom: bm.getZoom(), pitch: bm.getPitch(), bearing: bm.getBearing() });
      });

      const layer = new BeaconsLayer();
      layerRef.current = layer;
      const publishCenter = (): void => {
        const el = beforeRef.current;
        const c = bm.getCenter();
        if (!el || !c) return;
        el.dataset.aegisCenterLng = c.lng.toFixed(4);
        el.dataset.aegisCenterLat = c.lat.toFixed(4);
        el.dataset.aegisZoom = bm.getZoom().toFixed(2);
      };
      bm.on('moveend', publishCenter);
      bm.on('load', () => {
        if (disposed || !beforeMapRef.current) return;
        beforeMapRef.current.addLayer(layer);
        readyRef.current = true;
        setReady(true);
        onMapReady();
        publishCenter();
      });
      bm.on('click', (e) => {
        const hit = layerRef.current?.pick(e.point.x, e.point.y) ?? null;
        onCaseClickRef.current(hit);
      });
      bm.on('mousemove', (e) => {
        const canvas = bm.getCanvas();
        if (!canvas) return;
        const hit = layerRef.current?.pick(e.point.x, e.point.y) ?? null;
        canvas.style.cursor = hit ? 'pointer' : '';
      });
      bm.on('mousedown', killFlight);
      bm.on('touchstart', killFlight);
      bm.on('wheel', killFlight);

      setDebugHooks({
        __AEGIS_MAP_PROJECT__: (lng, lat) => beforeMapRef.current?.project([lng, lat]) ?? { x: -1, y: -1 },
        __AEGIS_FOCUS__: async (lng, lat) => {
          const m = beforeMapRef.current;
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
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        __AEGIS_LAYER__: () => layerRef.current as any,
        __AEGIS_CENTER__: () => {
          const c = beforeMapRef.current?.getCenter();
          return c ? { lng: c.lng, lat: c.lat, zoom: beforeMapRef.current!.getZoom() } : null;
        },
      });
    })();
    return () => {
      disposed = true;
      clearDebugHooks();
      killFlight();
      afterMapRef.current?.remove();
      bmap?.remove();
      beforeMapRef.current = null;
      afterMapRef.current = null;
      layerRef.current = null;
      readyRef.current = false;
    };
  }, [onMapReady]);

  const mapModeRef = useRef(mapMode);
  mapModeRef.current = mapMode;

  // ---- projection mode switch (applies to BOTH maps) ------------------------
  useEffect(() => {
    const b = beforeMapRef.current;
    const a = afterMapRef.current;
    if (!b || !a || !ready) return;
    const patch = (m: MLMap): void => {
      const p = m as unknown as {
        setProjection?: (p: { type: string }) => void;
        setSky?: (s: Record<string, unknown>) => void;
        setTerrain?: (t: { source: string; exaggeration: number } | null) => void;
      };
      if (mapMode === 'globe') {
        p.setProjection?.({ type: 'globe' });
        p.setSky?.({
          'sky-color': '#04060c',
          'horizon-color': '#0a1626',
          'fog-color': '#04060a',
          'fog-ground-blend': 0.55,
          'horizon-fog-blend': 0.5,
          'sky-horizon-blend': 0.85,
        });
        p.setTerrain?.({ source: 'aegis-terrain', exaggeration: TERRAIN_EXAGGERATION });
      } else if (mapMode === 'terrain') {
        p.setProjection?.({ type: 'mercator' });
        p.setSky?.({});
        p.setTerrain?.({ source: 'aegis-terrain', exaggeration: TERRAIN_EXAGGERATION });
        m.easeTo({ pitch: 58, duration: 600 });
      } else {
        p.setProjection?.({ type: 'mercator' });
        p.setSky?.({});
        p.setTerrain?.(null);
        m.easeTo({ pitch: 0, duration: 600 });
      }
    };
    patch(b);
    patch(a);
  }, [mapMode, ready]);

  // ---- beacon feed ----------------------------------------------------------
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer || !manifest || !ready) return;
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
    const map = beforeMapRef.current;
    if (!map || !ready) return;
    const t = cameraCmd.target;
    const pitchFor = (tg: CameraTarget): number => (mapModeRef.current === '2d' ? 0 : tg.kind === 'case' ? 55 : 45);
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
        zoom: Math.max(14.8, map.getZoom()),
        pitch: pitchFor(t),
        bearing: map.getBearing(),
        duration: 2.8,
      });
    }
  }, [cameraCmd, ready]);

  // ---- v8 LIVE DRAPES: per-epoch georeferenced rasters on both maps --------
  const drapes = selectedCase?.drapes;
  const epochCount = Math.max(selectedCase?.epochs?.length ?? 0, drapes?.sar.length ?? 0);
  const idxA = epochCount ? clamp(epochA, 0, epochCount - 1) : 0;
  const idxB = epochCount ? clamp(epochB, 0, epochCount - 1) : 0;
  const epochsForCase = selectedCase?.epochs ?? [];

  const drapeFor = useCallback(
    (idx: number): string => {
      if (!drapes) return '';
      const i = clamp(idx, 0, drapes.sar.length - 1);
      if (sensor === 'optical') return drapes.opt[i] ?? '';
      if (sensor === 'basemap') return '';
      return drapes.sar[i] ?? '';
    },
    [drapes, sensor],
  );

  const beforeUrl = drapeFor(idxA);
  const afterUrl = drapeFor(idxB);
  const xrayUrl =
    sensor === 'xray' && drapes ? drapes.xray[clamp(idxB, 0, drapes.xray.length - 1)] ?? null : null;
  const isCurtain = Boolean(drapes && (beforeUrl || afterUrl));

  useEffect(() => {
    const b = beforeMapRef.current;
    const a = afterMapRef.current;
    if (!b || !a || !ready) return;
    for (const [map, url, id] of [
      [b, beforeUrl, 'aegis-drape-before'],
      [a, afterUrl, 'aegis-drape-after'],
    ] as [MLMap, string, string][]) {
      try {
        if (map.getLayer(`${id}-lyr`)) map.removeLayer(`${id}-lyr`);
        if (map.getSource(`${id}-src`)) map.removeSource(`${id}-src`);
      } catch {
        /* detached */
      }
      if (url && drapes) {
        const [w, s, e, n] = drapes.bounds;
        try {
          map.addSource(`${id}-src`, {
            type: 'image',
            url,
            coordinates: [
              [w, n],
              [e, n],
              [e, s],
              [w, s],
            ],
          });
          map.addLayer({
            id: `${id}-lyr`,
            type: 'raster',
            source: `${id}-src`,
            paint: { 'raster-opacity': opacity / 100, 'raster-fade-duration': 0 },
          });
        } catch (err) {
          devLog('drape layer skipped:', err instanceof Error ? err.message : err);
        }
      }
    }
    // X-RAY Δ overlay on the AFTER side only
    try {
      if (a.getLayer('aegis-xray-lyr')) a.removeLayer('aegis-xray-lyr');
      if (a.getSource('aegis-xray-src')) a.removeSource('aegis-xray-src');
      if (xrayUrl && drapes) {
        const [w, s, e, n] = drapes.bounds;
        a.addSource('aegis-xray-src', {
          type: 'image',
          url: xrayUrl,
          coordinates: [
            [w, n],
            [e, n],
            [e, s],
            [w, s],
          ],
        });
        a.addLayer({
          id: 'aegis-xray-lyr',
          type: 'raster',
          source: 'aegis-xray-src',
          paint: { 'raster-opacity': 0.92, 'raster-fade-duration': 0 },
        });
      }
    } catch (err) {
      devLog('xray layer skipped:', err instanceof Error ? err.message : err);
    }
  }, [beforeUrl, afterUrl, xrayUrl, drapes, opacity, ready]);

  // curtain clip on the AFTER container (CSS — 60fps, deterministic)
  useEffect(() => {
    const wrap = afterWrapRef.current;
    if (!wrap) return;
    wrap.style.clipPath = `inset(0 0 0 ${curtainPos}%)`;
    const cell = wrap.parentElement;
    if (cell) cell.setAttribute('data-curtain-pos', String(Math.round(curtainPos)));
  }, [curtainPos]);

  const epTag = (i: number): string => epochsForCase[i]?.tag ?? `T${i}`;
  const epDate = (i: number): string => epochsForCase[i]?.date ?? '';

  return (
    <div
      className="ws-map"
      data-testid="globe-primary"
      data-active-drape-before={beforeUrl || 'none'}
      data-active-drape-after={afterUrl || 'none'}
      data-active-sensor={sensor}
      data-curtain-pos={Math.round(curtainPos)}
    >
      <div className="map-container" ref={beforeRef} />
      <div className="map-after-clip" ref={afterWrapRef} aria-hidden="true">
        <div className="map-container" />
      </div>

      {/* NATIVE range curtain — the permanent GATE4 fix. Mouse, touch,
          keyboard arrows and Playwright all drive this deterministically. */}
      {isCurtain && (
        <>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(curtainPos)}
            aria-label="Before and after map comparison"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(curtainPos)}
            data-testid="curtain-range"
            className="curtain-range"
            style={{ left: `calc(${curtainPos}% - 28px)` }}
            onChange={(e) => setCurtainPos(clamp(Number(e.target.value), 0, 100))}
          />
          <div className="curtain-line" style={{ left: `${curtainPos}%` }} aria-hidden="true">
            <div className="curtain-grip">{'<>'}</div>
          </div>
          <div className="curtain-tag is-left">
            BEFORE · {epTag(idxA)} {epDate(idxA)}
          </div>
          <div className="curtain-tag is-right">
            AFTER · {epTag(idxB)} {epDate(idxB)}
          </div>
        </>
      )}

      {/* Sensor layer bar — top-right INSIDE the map cell (docked, compact) */}
      <div className="sensor-bar" data-testid="sensor-hud">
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
          <input
            type="range"
            min={0}
            max={100}
            value={opacity}
            aria-label="Drape opacity"
            data-testid="opacity-slider"
            onChange={(e) => setOpacity(Number(e.target.value))}
          />
        </label>
      </div>

      {/* Case Intel Card — compact, bottom-left, never covers the center */}
      {selectedCase && (
        <div className={`intel-card${dossierOpen ? ' is-hidden' : ''}`} data-testid="intel-card">
          <span className="intel-title">{selectedCase.headline}</span>
          <button className="btn-dl mono" data-testid="open-dossier" onClick={onOpenDossier}>
            OPEN FULL DOSSIER
          </button>
        </div>
      )}
      <span className="map-attrib mono">{ESRI_ATTRIBUTION}</span>
    </div>
  );
}
