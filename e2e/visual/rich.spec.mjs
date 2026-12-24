// Rich view screenshots (RICH_SPEC §8): each corpus document in the Rich
// harness (`app/visual/rich.html`, the app's editor + Rich extension), GitHub
// light / dark, the other themes on the Preview's few documents. Baselines:
// `rich-<doc>-<theme>.png`; CI (macOS) makes the reference ones at the Rich
// gate (`update-visual`), local ones are written when missing and ignored
// by git until then (`.gitignore`).
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { CORPUS_JSON } from './global-setup.mjs';
import { RICH_PORT } from './playwright.config.mjs';
import { sizeToContent } from './settle.mjs';

const corpus = JSON.parse(readFileSync(CORPUS_JSON, 'utf8'));

const THEMES = [
  { name: 'light', appearance: 'light', palette: 'github' },
  { name: 'dark', appearance: 'dark', palette: 'github' },
];
/** The other families, light and dark. */
const OTHERS = ['solarized', 'catppuccin', 'flexoki', 'gruvbox'].flatMap((palette) =>
  ['light', 'dark'].map((appearance) => ({
    name: `${palette}-${appearance}`,
    appearance,
    palette,
  })),
);
const OTHERS_DOCS = new Set(['01-gfm-basics', '04-alerts', '07-mermaid-code']);

for (const [name, doc] of Object.entries(corpus)) {
  const themes = OTHERS_DOCS.has(name) ? [...THEMES, ...OTHERS] : THEMES;
  for (const theme of themes) {
    test(`rich · ${name} · ${theme.name}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme.appearance });
      await page.goto(`http://localhost:${RICH_PORT}/visual/rich.html`);
      await page.waitForFunction(() => !!window.pomeRich);
      await page.evaluate(({ doc, theme }) => window.pomeRich.load(doc.text, doc.blocks, theme), {
        doc,
        theme,
      });
      // CodeMirror draws the lines near its viewport, math / diagrams draw
      // later: grow the page until every line is drawn and its height stable.
      await sizeToContent(page, { editor: true, root: '.cm-rich-block' });
      await expect(page).toHaveScreenshot(`rich-${name}-${theme.name}.png`);
    });
  }
}
