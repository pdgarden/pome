// Visual baselines of the preview (EDITOR_SPEC §13.4): Playwright's WebKit
// renders `preview.html` (the Vite build) with each corpus document, in the
// GitHub light / dark and Solarized light / dark themes. Baselines are made
// on macOS (fonts): CI runs this on a macOS runner.
//
//   npm run visual            compare with e2e/visual/__screenshots__/
//   npm run visual:update     write new baselines (review them in the PR diff)
//
// Playwright's WebKit is close to, not the same as, the app's WKWebView
// (another WebKit build, no Tauri): the baselines guard the preview's CSS /
// DOM against regressions; the app itself is checked by `npm run e2e`.
import { defineConfig, devices } from '@playwright/test';

const PORT = 4179;

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.mjs',
  outputDir: '../../target/visual/results',
  snapshotPathTemplate: '{testDir}/__screenshots__/{arg}{ext}',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI
    ? [['list'], ['html', { outputFolder: '../../target/visual/report', open: 'never' }]]
    : [['list'], ['html', { outputFolder: '../../target/visual/report', open: 'never' }]],
  globalSetup: './global-setup.mjs',
  expect: {
    toHaveScreenshot: {
      // Per pixel 0.02 (YIQ): 0.05 and the default 0.2 let a body-text color
      // change (#1f2328 → #2f2338) pass. At most 0.1 % of pixels may differ.
      maxDiffPixelRatio: 0.001,
      threshold: 0.02,
      animations: 'disabled',
      caret: 'hide',
    },
  },
  use: {
    ...devices['Desktop Safari'],
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 900, height: 900 },
    deviceScaleFactor: 1,
    colorScheme: 'light',
    locale: 'en-US',
    timezoneId: 'UTC',
  },
  projects: [{ name: 'webkit', use: { browserName: 'webkit' } }],
  webServer: {
    command: `npx vite build --logLevel warn && npx vite preview --port ${PORT} --strictPort`,
    cwd: '../..',
    port: PORT,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
