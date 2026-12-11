// Builds the Rich visual harness (`app/visual/rich.html`) on its own, into
// target/visual/rich-dist: never part of the app's build (`vite.config.ts`).
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const root = resolve(import.meta.dirname, '../../app');

export default defineConfig({
  root,
  clearScreen: false,
  logLevel: 'warn',
  build: {
    outDir: resolve(import.meta.dirname, '../../target/visual/rich-dist'),
    emptyOutDir: true,
    target: 'safari16',
    rollupOptions: { input: { rich: resolve(root, 'visual/rich.html') } },
  },
});
