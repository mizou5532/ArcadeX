import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Rend uniquement le renderer, sans Electron (dev:web, captures d'écran).
export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  resolve: { alias: { '@shared': resolve(__dirname, 'src/shared') } },
  plugins: [react(), tailwindcss()],
  build: { outDir: resolve(__dirname, 'dist/web'), emptyOutDir: true },
  server: { port: 5173 },
  preview: { port: 4173 },
});
