export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Resolve a manifest-relative asset path (e.g. "data/panels/x.png") against the
 * document base URI so the app works both from a server root and from a
 * sub-path deployment (GitHub Pages). Absolute http(s)/data URLs pass through.
 */
export function resolveAssetPath(p: string): string {
  if (/^(https?:|data:|blob:)/i.test(p)) return p;
  return new URL(p, document.baseURI).href;
}
