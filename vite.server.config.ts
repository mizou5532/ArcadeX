import path from 'node:path';
import { defineConfig } from 'vite';

/** Programme du serveur maison (MacBook) : un seul fichier Node, `dist-server/arcadex-serveur.mjs`. */
export default defineConfig({
  resolve: { alias: { '@shared': path.resolve(__dirname, 'src/shared') } },
  ssr: { noExternal: true },
  build: {
    ssr: 'src/server/serveur.ts',
    outDir: 'dist-server',
    emptyOutDir: true,
    target: 'node20',
    minify: false,
    rollupOptions: {
      output: { format: 'es', entryFileNames: 'arcadex-serveur.mjs', inlineDynamicImports: true },
    },
  },
});
