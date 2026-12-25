import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Deploy profile (GitHub Pages via credential-free MCP channel):
//   * `three` is an ESM import-map external (jsDelivr)
//   * `react`/`react-dom` are ESM import-map externals (esm.sh, single
//     instance guaranteed via ?deps pinning)
//   * `maplibre-gl` loads as a UMD global from jsDelivr (see index.html +
//     GlobeMap loader) — only type-only imports remain, erased at build time
//   * gsap stays bundled (71 KB, cache-busted)
// Vitest is unaffected: the unit suite imports only the pure manifest module.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    target: 'es2020',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      external: ['three', 'react', 'react-dom', 'react/jsx-runtime', 'react-dom/client', 'gsap'],
      output: {
        // Channel-aware chunking: each emitted file must stay small enough to
        // travel through the credential-free deploy channel, so the app code
        // splits along its natural seams (map stack / UI components / core).
        manualChunks(id: string) {
          if (id.includes('src/components/GlobeMap') || id.includes('src/lib/beacons-layer')
            || id.includes('src/lib/camera') || id.includes('src/lib/mapStyle')) return 'mapstack';
          if (id.includes('src/components/')) return 'ui';
          if (id.includes('src/lib/')) return 'core';
          return undefined;
        },
      },
    },
  },
});
