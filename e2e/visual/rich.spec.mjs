// Rich view screenshots (RICH_SPEC §8): each corpus document in the Rich
// harness (`app/visual/rich.html`, the app's editor + Rich extension), GitHub
// light / dark, Solarized on the Preview's few documents. Baselines:
// `rich-<doc>-<theme>.png`; CI (macOS) makes the reference ones at the Rich
// gate (`update-visual`), local ones are written when missing and ignored
// by git until then (`.gitignore`).
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { CORPUS_JSON } from './global-setup.mjs';
import { RICH_PORT } from './playwright.config.mjs';

const corpus = JSON.parse(readFileSync(CORPUS_JSON, 'utf8'));

const THEMES = [
  { name: 'light', appearance: 'light', palette: 'github' },
  { name: 'dark', appearance: 'dark', palette: 'github' },
];
const SOLARIZED = [
  { name: 'solarized-light', appearance: 'light', palette: 'solarized' },
  { name: 'solarized-dark', appearance: 'dark', palette: 'solarized' },
];
const SOLARIZED_DOCS = new Set(['01-gfm-basics', '04-alerts', '07-mermaid-code']);

/** Tallest page captured (CSS px): long READMEs are cut there. */
const MAX_HEIGHT = 4000;

for (const [name, doc] of Object.entries(corpus)) {
  const themes = SOLARIZED_DOCS.has(name) ? [...THEMES, ...SOLARIZED] : THEMES;
  for (const theme of themes) {
    test(`rich · ${name} · ${theme.name}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme.appearance });
      await page.goto(`http://localhost:${RICH_PORT}/visual/rich.html`);
      await page.waitForFunction(() => !!window.pomeRich);
      await page.evaluate(({ doc, theme }) => window.pomeRich.load(doc.text, doc.blocks, theme), {
        doc,
        theme,
      });
      // Every line drawn (CodeMirror draws the viewport): the page as tall as
      // the document, up to the cap.
      for (let i = 0; i < 3; i++) {
        const height = await page.evaluate(
          () => document.querySelector('.cm-scroller')?.scrollHeight ?? 900,
        );
        await page.setViewportSize({ width: 900, height: Math.min(height, MAX_HEIGHT) });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
      }
      await page.evaluate(() => document.fonts.ready);
      await page.waitForFunction(() => {
        const math = [...document.querySelectorAll('.cm-rich-block .math[data-math]')];
        const diagrams = [...document.querySelectorAll('.cm-rich-block div.mermaid')];
        return (
          !document.querySelector('.cm-rich-math-pending') &&
          math.every((m) => m.dataset.drawn !== undefined || m.classList.contains('math-error')) &&
          diagrams.every((d) => /\b(drawn|failed|error)\b/.test(d.className))
        );
      });
      await expect(page).toHaveScreenshot(`rich-${name}-${theme.name}.png`);
    });
  }
}
