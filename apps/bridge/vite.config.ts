import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// Relative base so the build works on GitHub Pages and from `npx blueprint-sound serve`.
export default defineConfig({
  base: './',
  resolve: {
    alias: { 'blueprint-sound': fileURLToPath(new URL('../../packages/blueprint-sound/src/index.ts', import.meta.url)) },
  },
  build: { outDir: 'dist', emptyOutDir: true },
});
