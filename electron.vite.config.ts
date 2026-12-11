import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { buildCsp } from './src/shared/csp';

const alias = { '@shared': resolve(__dirname, 'src/shared') };

const cspMetaPlugin = {
  name: 'arcadex-csp-meta',
  apply: 'build' as const,
  transformIndexHtml() {
    return [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: buildCsp({ target: 'electron' }) }, injectTo: 'head-prepend' as const }];
  },
};

export default defineConfig({
  main: { resolve: { alias } },
  preload: { resolve: { alias } },
  renderer: {
    resolve: { alias },
    plugins: [react(), tailwindcss(), cspMetaPlugin],
    // N° 19 : code du rendu compressé dans l'appli installée (3,76 Mo sans compression).
    build: { minify: true },
  },
});
