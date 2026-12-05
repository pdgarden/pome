import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

const root = resolve(import.meta.dirname, 'app');
const host = process.env.TAURI_DEV_HOST;

// Two entry points served from the app's own origin, so the preview iframe is
// same-origin with the shell (EDITOR_SPEC §7).
export default defineConfig({
  root,
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    watch: { ignored: ['**/src-tauri/**', '**/target/**'] },
  },
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
  build: {
    outDir: resolve(import.meta.dirname, 'dist'),
    emptyOutDir: true,
    // WKWebView on macOS 13+ ~ Safari 16 (oldest supported WebKit, §2).
    target: 'safari16',
    rollupOptions: {
      input: {
        index: resolve(root, 'index.html'),
        preview: resolve(root, 'preview.html'),
      },
    },
  },
  test: {
    root: import.meta.dirname,
    include: ['app/**/*.test.ts', 'scripts/**/*.test.mjs'],
    environment: 'node',
  },
});
