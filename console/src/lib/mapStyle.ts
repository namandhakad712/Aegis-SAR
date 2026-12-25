import type { StyleSpecification } from 'maplibre-gl';
import { footprintRing, type ManifestCase } from './manifest';
import { resolveAssetPath } from './util';

export const ESRI_ATTRIBUTION =
  'Imagery: Esri, Maxar, Earthstar Geographics | Terrain: AWS Open Data Terrain Tiles';

/** config/pipeline.yaml ui.terrain.exaggeration window is 1.2-1.6. */
export const TERRAIN_EXAGGERATION = 1.4;

export const WORLD_VIEW = { lng: 12, lat: 22, zoom: 1.42, pitch: 0, bearing: 0 } as const;

const ESRI_TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

/** AWS Terrarium raster-dem tiles — real 3D terrain (config: aws_terrarium). */
const TERRARIUM_TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

export function baseStyle(): StyleSpecification {
  return {
    version: 8,
    name: 'aegis-tactical-globe',
    sources: {
      'esri-imagery': {
        type: 'raster',
        tiles: [ESRI_TILE_URL],
        tileSize: 256,
        maxzoom: 19,
        attribution: ESRI_ATTRIBUTION,
      },
      'aegis-terrain': {
        type: 'raster-dem',
        tiles: [TERRARIUM_TILE_URL],
        encoding: 'terrarium',
        tileSize: 256,
        maxzoom: 14,
      },
    },
    layers: [
      { id: 'aegis-background', type: 'background', paint: { 'background-color': '#04060a' } },
      {
        id: 'esri-imagery-layer',
        type: 'raster',
        source: 'esri-imagery',
        paint: {
          'raster-saturation': -0.18,
          'raster-contrast': 0.08,
          'raster-brightness-max': 0.94,
        },
      },
    ],
    terrain: { source: 'aegis-terrain', exaggeration: TERRAIN_EXAGGERATION },
  };
}

export interface SarOverlay {
  sourceId: string;
  layerId: string;
  url: string;
  opacity: number;
  coordinates: [[number, number], [number, number], [number, number], [number, number]];
}

/**
 * Contract convention for audit.panels (6 PNG chips):
 *   panels[0] = SAR T0, panels[1] = SAR T1, panels[2] = optical chip,
 *   panels[3..5] = auxiliary evidence chips.
 */
const PANEL_OPTICAL_INDEX = 2;

export function opticalPanelPath(c: ManifestCase): string {
  return c.audit.panels[PANEL_OPTICAL_INDEX] ?? '';
}

export function sarPanelPaths(c: ManifestCase): [string, string] {
  return [c.audit.panels[0] ?? '', c.audit.panels[1] ?? ''];
}

/** Georeferenced COG overlay PNGs for the X-Ray lens, placed via case center + area. */
export function sarOverlaysForCase(c: ManifestCase): SarOverlay[] {
  const corners = footprintRing(
    c.center,
    c.area_m2,
  ) as SarOverlay['coordinates'];
  const out: SarOverlay[] = [];
  const add = (key: 'delta_z' | 'pol_rgb', suffix: string, opacity: number): void => {
    const path = c.audit.cogs[key];
    if (!path) return;
    out.push({
      sourceId: `aegis-sar-src-${c.case_id}-${suffix}`,
      layerId: `aegis-sar-lyr-${c.case_id}-${suffix}`,
      url: resolveAssetPath(path),
      opacity,
      coordinates: corners,
    });
  };
  add('delta_z', 'dz', 0.85);
  add('pol_rgb', 'pol', 0.5);
  return out;
}
