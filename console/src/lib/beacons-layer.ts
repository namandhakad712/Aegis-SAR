import type { CustomLayerInterface, CustomRenderMethodInput, Map as MLMap } from 'maplibre-gl';
import type * as T from 'three';

/**
 * Three.js glowing beacons rendered inside the MapLibre scene.
 *
 * Anchoring strategy (verified against MapLibre 5.24 globe): the custom-layer
 * MVP's world space differs per projection, so instead of feeding mercator
 * coordinates into that matrix, every beacon is anchored with MapLibre's own
 * `map.project` (the same projection the terrain uses) and drawn in CLIP
 * space with an identity camera. Geometry is meter-sized, converted to screen
 * px via a local project() derivative, and normalized so each marker stays
 * ~MARKER_PX tall at every zoom while its ground ring keeps the real
 * footprint proportions. This is deterministic, projection-proof, and keeps
 * the pick path in the same screen space the eye sees.
 */

type ThreeNS = typeof import('three');

export interface BeaconDatum {
  id: string;
  lng: number;
  lat: number;
  areaM2: number;
  color: string;
  muted: boolean;
}

interface BeaconNode {
  id: string;
  group: T.Group;
  halo: T.Mesh;
  beam: T.Mesh;
  lng: number;
  lat: number;
  meterHeight: number;
  /** Screen anchor + grab radius cached from the last render (CSS px). */
  sx: number;
  sy: number;
  radiusPx: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

const MARKER_PX = 120;
const MIN_GRAB_PX = 22;

export class BeaconsLayer implements CustomLayerInterface {
  readonly id = 'aegis-beacons-3d';
  type: 'custom' = 'custom';
  renderingMode: '3d' = '3d';

  private map: MLMap | null = null;
  private THREE: ThreeNS | null = null;
  private renderer: T.WebGLRenderer | null = null;
  private scene: T.Scene | null = null;
  private camera: T.Camera | null = null;
  private nodes: BeaconNode[] = [];
  private alerts: BeaconDatum[] = [];
  private confounders: BeaconDatum[] = [];
  private showConfounders = false;
  private pulseActive = false;
  private dirty = true;

  hasPicks(): boolean {
    return this.THREE !== null && this.nodes.length > 0;
  }

  setData(alerts: BeaconDatum[], confounders: BeaconDatum[], showConfounders: boolean): void {
    this.alerts = alerts;
    this.confounders = confounders;
    this.showConfounders = showConfounders;
    this.dirty = true;
    this.map?.triggerRepaint();
  }

  setPulse(active: boolean): void {
    this.pulseActive = active;
  }

  onAdd(map: MLMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.map = map;
    void import('three').then((THREE) => {
      if (this.map !== map) return;
      this.THREE = THREE;
      this.renderer = new THREE.WebGLRenderer({
        canvas: map.getCanvas(),
        context: gl as WebGL2RenderingContext,
        antialias: true,
      });
      this.renderer.autoClear = false;
      this.scene = new THREE.Scene();
      // Identity camera: beacon groups carry CLIP-space positions directly.
      this.camera = new THREE.Camera();
      this.dirty = true;
      map.triggerRepaint();
    });
  }

  onRemove(): void {
    this.disposeAll();
    this.renderer?.dispose();
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.THREE = null;
    this.map = null;
  }

  private disposeObject(obj: T.Object3D): void {
    const mesh = obj as T.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as T.Material | T.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else if (mat) mat.dispose();
  }

  private disposeAll(): void {
    if (this.scene) {
      for (const node of this.nodes) {
        this.scene.remove(node.group);
        node.group.traverse((o) => this.disposeObject(o));
      }
    }
    this.nodes = [];
  }

  /** Beacon geometry authored in meters, Y-up, normalized to screen px. */
  private buildBeacon(THREE: ThreeNS, scene: T.Scene, d: BeaconDatum): BeaconNode {
    const color = new THREE.Color(d.color);
    const s = Math.sqrt(Math.max(d.areaM2, 50));
    const h = clamp(24 + s * 1.05, 26, 150);
    const r = clamp(s / 5, 3.5, 30);
    const group = new THREE.Group();

    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 0.62, r, h, 24, 1),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: d.muted ? 0.42 : 0.9,
        depthTest: false,
        depthWrite: false,
      }),
    );
    body.position.y = h / 2;

    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 0.13, r * 0.13, h * 2.2, 10, 1, true),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: d.muted ? 0.08 : 0.2,
        blending: THREE.AdditiveBlending,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    beam.position.y = h * 1.1;

    const orbR = Math.max(r * 0.3, 2.4);
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(orbR, 16, 12),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: d.muted ? 0.4 : 0.95,
        blending: THREE.AdditiveBlending,
        depthTest: false,
        depthWrite: false,
      }),
    );
    orb.position.y = h + orbR * 0.6;

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(r * 1.6, r * 1.85, 48),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: d.muted ? 0.18 : 0.55,
        side: THREE.DoubleSide,
        depthTest: false,
        depthWrite: false,
      }),
    );
    ring.position.y = 0.6;

    const halo = new THREE.Mesh(
      new THREE.RingGeometry(r * 1.85, r * 2.1, 48),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.3,
        side: THREE.DoubleSide,
        depthTest: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    halo.position.y = 0.8;

    group.add(body, beam, orb, ring, halo);
    // Clip-space rendering: three's frustum logic does not apply to identity
    // projection + NDC positions — never cull.
    group.traverse((o) => {
      o.frustumCulled = false;
    });
    scene.add(group);
    return { id: d.id, group, halo, beam, lng: d.lng, lat: d.lat,
             meterHeight: h, sx: 0, sy: 0, radiusPx: MIN_GRAB_PX };
  }

  private rebuild(): void {
    const THREE = this.THREE;
    const scene = this.scene;
    if (!THREE || !scene) return;
    this.disposeAll();
    const items = [...this.alerts, ...(this.showConfounders ? this.confounders : [])];
    for (const d of items) this.nodes.push(this.buildBeacon(THREE, scene, d));
    this.dirty = false;
  }

  render(
    _gl: WebGLRenderingContext | WebGL2RenderingContext,
    _options: CustomRenderMethodInput,
  ): void {
    const map = this.map;
    const renderer = this.renderer;
    const scene = this.scene;
    const camera = this.camera;
    if (!map || !renderer || !scene || !camera) return;
    if (this.dirty) this.rebuild();

    const rect = map.getCanvas().getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const pxToNdcX = 2 / rect.width;
    const pxToNdcY = 2 / rect.height;

    const time = performance.now() / 1000;
    for (const node of this.nodes) {
      const p = map.project([node.lng, node.lat]);
      // local vertical scale (px per meter) from maplibre's own projection
      const p2 = map.project([node.lng, node.lat + 0.001]);
      const pxPerMeter = Math.max(Math.hypot(p2.x - p.x, p2.y - p.y) / 111.32, 1e-6);
      const k = MARKER_PX / Math.max(node.meterHeight * pxPerMeter, 1e-6);
      const scale = clamp(k, 0.25, 4000);

      node.sx = p.x;
      node.sy = p.y;
      node.group.position.set(
        p.x * pxToNdcX - 1,
        1 - p.y * pxToNdcY,
        0,
      );
      node.group.scale.set(pxPerMeter * scale * pxToNdcX, pxPerMeter * scale * pxToNdcY, 1);
      node.radiusPx = clamp(node.meterHeight * pxPerMeter * scale * 0.7, MIN_GRAB_PX, 160);

      const phase = this.pulseActive
        ? (Math.sin(time * 5.4) + 1) / 2
        : 0.14 + 0.08 * Math.sin(time * 1.4 + node.lng);
      const haloMat = node.halo.material as T.MeshBasicMaterial;
      haloMat.opacity = 0.1 + phase * 0.42;
      node.halo.scale.setScalar(1 + phase * 2.1);
      const beamMat = node.beam.material as T.MeshBasicMaterial;
      beamMat.opacity = 0.08 + phase * 0.22;
    }

    renderer.resetState();
    renderer.render(scene, camera);
    map.triggerRepaint();
  }

  /**
   * Screen-space beacon pick at canvas pixel coordinates — the same space the
   * markers are drawn in (map.project anchors), so what you see is what you
   * hit. Nearest beacon within its grab radius wins.
   */
  pick(px: number, py: number): string | null {
    if (!this.map || this.nodes.length === 0) return null;
    const rect = this.map.getCanvas().getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    let bestId: string | null = null;
    let bestD2 = Infinity;
    for (const node of this.nodes) {
      const dx = px - node.sx;
      const dy = py - node.sy;
      const d2 = dx * dx + dy * dy;
      const r = node.radiusPx;
      if (d2 <= r * r && d2 < bestD2) {
        bestD2 = d2;
        bestId = node.id;
      }
    }
    return bestId;
  }
}
