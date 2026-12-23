import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * AEGIS-SAR pure-kernel test harness.
 * Node environment only: the physics kernel and export generators are
 * dependency-free pure TypeScript (no DOM, no Prisma, no Next.js runtime).
 */
export default defineConfig({
  resolve: {
    // Mirror tsconfig "@/*" -> "./src/*" so tests import the kernel exactly
    // like application code does (e.g. '@/lib/physics').
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Coverage intentionally off: this suite is a physics-fidelity harness,
    // not a line-coverage harness.
    coverage: {
      enabled: false,
    },
  },
});
