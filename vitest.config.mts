import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@shared': fileURLToPath(new URL('./src/shared', import.meta.url)) } },
  test: {
    environment: 'node',
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['test/setup.ts'],
    // Les machines de GitHub (surtout Windows) sont parfois lentes : plus de marge là-bas.
    testTimeout: process.env.CI ? 20_000 : 5_000,
  },
});
