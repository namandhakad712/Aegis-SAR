/**
 * DEV-ONLY debug surface used by the Playwright truth suite to drive the real
 * WebGL beacon picking path (no synthetic markers, no DOM shortcuts).
 * Stripped in production builds.
 */
export interface AegisDebugHooks {
  __AEGIS_MAP_PROJECT__: (lng: number, lat: number) => { x: number; y: number };
  __AEGIS_FOCUS__: (lng: number, lat: number) => Promise<void>;
  __AEGIS_PICK_READY__: () => boolean;
  __AEGIS_PICK__: (x: number, y: number) => string | null;
  /** v7 QA: current map center + zoom (India-framing gate). */
  __AEGIS_CENTER__: () => { lng: number; lat: number; zoom: number } | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  __AEGIS_LAYER__: () => any;
}

declare global {
  interface Window {
    __AEGIS_MAP_PROJECT__?: AegisDebugHooks['__AEGIS_MAP_PROJECT__'];
    __AEGIS_FOCUS__?: AegisDebugHooks['__AEGIS_FOCUS__'];
    __AEGIS_PICK_READY__?: AegisDebugHooks['__AEGIS_PICK_READY__'];
    __AEGIS_PICK__?: AegisDebugHooks['__AEGIS_PICK__'];
    __AEGIS_LAYER__?: AegisDebugHooks['__AEGIS_LAYER__'];
    __AEGIS_CENTER__?: AegisDebugHooks['__AEGIS_CENTER__'];
  }
}

export function setDebugHooks(hooks: AegisDebugHooks): void {
  if (!import.meta.env.DEV) return;
  window.__AEGIS_MAP_PROJECT__ = hooks.__AEGIS_MAP_PROJECT__;
  window.__AEGIS_FOCUS__ = hooks.__AEGIS_FOCUS__;
  window.__AEGIS_PICK_READY__ = hooks.__AEGIS_PICK_READY__;
  window.__AEGIS_PICK__ = hooks.__AEGIS_PICK__;
  window.__AEGIS_LAYER__ = hooks.__AEGIS_LAYER__;
  window.__AEGIS_CENTER__ = hooks.__AEGIS_CENTER__;
}

export function clearDebugHooks(): void {
  window.__AEGIS_MAP_PROJECT__ = undefined;
  window.__AEGIS_FOCUS__ = undefined;
  window.__AEGIS_PICK_READY__ = undefined;
  window.__AEGIS_PICK__ = undefined;
  window.__AEGIS_LAYER__ = undefined;
  window.__AEGIS_CENTER__ = undefined;
}
