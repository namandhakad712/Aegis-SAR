import type { Map as MLMap } from 'maplibre-gl';
import { getGsap } from './gsap-loader';
import type { ManifestCase, ManifestSector } from './manifest';

export type CameraTarget =
  | { kind: 'world' }
  | { kind: 'sector'; sector: ManifestSector }
  | { kind: 'case'; c: ManifestCase };

export interface CameraCmd {
  seq: number;
  target: CameraTarget;
}

export interface FlightTarget {
  lng: number;
  lat: number;
  zoom: number;
  pitch: number;
  bearing: number;
  duration?: number;
}

type TweenLike = { kill: () => void };

let activeTween: TweenLike | null = null;
let flySeq = 0;

/** Cancel any in-flight GSAP camera tween (user grabs the globe, new command, unmount). */
export function killFlight(): void {
  flySeq += 1;
  activeTween?.kill();
  activeTween = null;
}

/**
 * GSAP-eased cinematic camera flight. jumpTo per tick keeps the terrain,
 * globe projection and Three.js custom layer perfectly in sync.
 */
export async function gsapFlyTo(map: MLMap, target: FlightTarget): Promise<void> {
  const { gsap } = await getGsap();
  killFlight();
  const seq = flySeq;
  const state = {
    lng: map.getCenter().lng,
    lat: map.getCenter().lat,
    zoom: map.getZoom(),
    pitch: map.getPitch(),
    bearing: map.getBearing(),
  };
  const dB = ((target.bearing - state.bearing + 540) % 360) - 180;
  const dest = {
    lng: target.lng,
    lat: target.lat,
    zoom: target.zoom,
    pitch: Math.min(Math.max(target.pitch, 0), 80),
    bearing: state.bearing + dB,
  };
  const tween = gsap.to(state, {
    ...dest,
    duration: target.duration ?? 2.4,
    ease: 'power3.inOut',
    onUpdate: () => {
      if (seq !== flySeq) {
        tween.kill();
        return;
      }
      map.jumpTo({
        center: [state.lng, state.lat],
        zoom: state.zoom,
        pitch: state.pitch,
        bearing: state.bearing,
      });
    },
    onComplete: () => {
      if (activeTween === tween) activeTween = null;
    },
  });
  activeTween = tween;
}
