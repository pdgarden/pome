// One screenshot per corpus document (RENDERING_SPEC features) and theme,
// compared with the approved baseline. See playwright.config.mjs.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { CORPUS_JSON } from './global-setup.mjs';

const corpus = JSON.parse(readFileSync(CORPUS_JSON, 'utf8'));

/** GitHub light / dark for every document; Solarized on a few rich ones. */
const THEMES = [
  { name: 'light', appearance: 'light', palette: 'github' },
  { name: 'dark', appearance: 'dark', palette: 'github' },
];
const SOLARIZED = [
  { name: 'solarized-light', appearance: 'light', palette: 'solarized' },
  { name: 'solarized-dark', appearance: 'dark', palette: 'solarized' },
];
const SOLARIZED_DOCS = new Set(['01-gfm-basics', '04-alerts', '07-mermaid-code']);

/** The app's default preview settings (EDITOR_SPEC §7, `settings.rs`). */
const PREFS = {
  toc: true,
  justify: true,
  language: 'en',
  codeMode: 'scroll',
  lineNumbers: false,
  tablesWide: false,
  minimap: true,
  remoteImages: 'block',
};

/** Tallest page captured (CSS px): long READMEs are cut there. */
const MAX_HEIGHT = 4000;

for (const [name, render] of Object.entries(corpus)) {
  const themes = SOLARIZED_DOCS.has(name) ? [...THEMES, ...SOLARIZED] : THEMES;
  for (const theme of themes) {
    test(`${name} · ${theme.name}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme.appearance });
      await page.goto('/preview.html');
      await page.waitForFunction(() => !!window.pomePreview);
      await page.evaluate(
        ({ render, theme, prefs }) => {
          const p = window.pomePreview;
          p.setTheme(theme.appearance, theme.appearance, theme.palette);
          p.setPrefs(prefs);
          p.setView('preview');
          p.show(
            render.blocks,
            { dir: null, file: null, url: (path) => path },
            {
              headings: render.headings,
            },
          );
        },
        { render, theme, prefs: PREFS },
      );
      // Everything "near" the viewport is drawn (highlighting, math,
      // diagrams are lazy): make the viewport the page, up to the cap.
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewportSize({ width: 900, height: Math.min(height, MAX_HEIGHT) });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForFunction(() => {
        const math = [...document.querySelectorAll('.math[data-math]')];
        const diagrams = [...document.querySelectorAll('div.mermaid')];
        return (
          math.every((m) => m.dataset.drawn !== undefined || m.classList.contains('math-error')) &&
          diagrams.every((d) => /\b(drawn|failed|error)\b/.test(d.className))
        );
      });
      await expect(page).toHaveScreenshot(`${name}-${theme.name}.png`);
    });
  }
}
