// One screenshot per corpus document (RENDERING_SPEC features) and theme,
// compared with the approved baseline. See playwright.config.mjs.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { CORPUS_JSON } from './global-setup.mjs';
import { sizeToContent } from './settle.mjs';

const corpus = JSON.parse(readFileSync(CORPUS_JSON, 'utf8'));

/** GitHub light / dark for every document; the other themes on a few rich ones. */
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

for (const [name, render] of Object.entries(corpus)) {
  const themes = OTHERS_DOCS.has(name) ? [...THEMES, ...OTHERS] : THEMES;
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
      // Math and diagrams change the height once drawn: size the page after.
      await sizeToContent(page);
      await expect(page).toHaveScreenshot(`${name}-${theme.name}.png`);
    });
  }
}
