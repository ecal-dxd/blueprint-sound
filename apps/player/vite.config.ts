import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { starterPack } from './build/starter-pack.js';

// Relative base so the build works on GitHub Pages and from `npx blueprint-sound serve`.
export default defineConfig({
  base: './',
  resolve: {
    alias: { 'blueprint-sound': fileURLToPath(new URL('../../packages/blueprint-sound/src/index.ts', import.meta.url)) },
  },
  plugins: [starterPack(fileURLToPath(new URL('../../packs/drone-starter/', import.meta.url)))],
  server: {
    // A phone opening the dev server from another device makes the core use
    // ws://<page host>/simdata (see ConnectOptions.url): pass it on to SimData.
    proxy: { '/simdata': { target: 'ws://127.0.0.1:8081', ws: true, rewrite: (path) => path.replace(/^\/simdata/, '') || '/' } },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Two pages: the Simple view (index.html, what students open first) and the Advanced view (advanced.html).
    rolldownOptions: {
      input: {
        simple: fileURLToPath(new URL('./index.html', import.meta.url)),
        advanced: fileURLToPath(new URL('./advanced.html', import.meta.url)),
      },
    },
  },
});
