/**
 * GSAP loader — UMD global channel (deploy profile).
 *
 * gsap ships as a UMD bundle (no ESM on CDN for the pinned 3.x line), loaded
 * via <script> in index.html exactly like maplibre-gl. Only the type import
 * remains at build time (erased); the runtime source is window.gsap.
 */
type GsapModule = typeof import('gsap');

let resolved: Promise<GsapModule> | null = null;

export function getGsap(): Promise<GsapModule> {
  resolved ??= new Promise<GsapModule>((resolve, reject) => {
    const w = window as unknown as { gsap?: { to?: unknown } };
    const ready = (globalGsap: { to?: unknown }) => {
      // Preserve the module-namespace contract: callers destructure
      // `const { gsap } = await getGsap()` — the UMD global IS gsap, so wrap
      // it in the same shape the old dynamic import returned.
      resolve({ gsap: globalGsap } as unknown as GsapModule);
    };
    if (w.gsap && w.gsap.to) return ready(w.gsap);
    const s = document.querySelector<HTMLScriptElement>('script[data-gsap]');
    if (!s) return reject(new Error('gsap UMD script tag missing'));
    s.addEventListener('load', () => {
      if (w.gsap) ready(w.gsap);
      else reject(new Error('gsap UMD loaded but global missing'));
    });
    s.addEventListener('error', () => reject(new Error('gsap UMD script failed to load')));
  });
  return resolved;
}
