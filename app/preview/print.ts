/**
 * Print copy (RENDERING_SPEC §18). WKWebView only prints a whole webview (the
 * app's shell included) and ignores `print()` inside an iframe, so the app
 * prints a copy of the article it puts in a shadow root of its own page,
 * shown only by its print stylesheet (`app/src/print.ts`). This builds that
 * copy: the page switched to the light theme while it is taken (diagrams
 * redrawn in light, then the screen theme comes back), its stylesheets as
 * CSS text with `:root` turned into `:host`, and a deep copy of the article
 * with each diagram's shadow root written out.
 */
import type { PrintCopy } from '../src/bridge';
import type { Appearance, Palette, ThemeMode } from '../src/theme';

/** `:root…` selectors → `:host(…)`: the copy lives in a shadow root. */
export function hostSelectors(css: string): string {
  return css.replace(/:root((?:[.#[:][^\s,{>+~]*)?)/g, (_, compound: string) =>
    compound ? `:host(${compound})` : ':host',
  );
}

/** The page's CSS rules as text: `@font-face` apart (no effect inside a shadow root). */
export function collectCss(doc: Document): { css: string; fonts: string } {
  let css = '';
  let fonts = '';
  for (const sheet of doc.styleSheets) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const r of rules) {
      if (r.cssText.startsWith('@font-face')) fonts += `${r.cssText}\n`;
      else css += `${r.cssText}\n`;
    }
  }
  return { css: hostSelectors(css), fonts };
}

/** A deep copy of the article; diagrams (SVG in a shadow root) included. */
export function copyArticle(article: HTMLElement): HTMLElement {
  const copy = article.cloneNode(true) as HTMLElement;
  copy.removeAttribute('id');
  // Lazy images not scrolled to yet would print empty.
  for (const img of copy.querySelectorAll('img[loading]')) img.removeAttribute('loading');
  const from = article.querySelectorAll('.mermaid-svg');
  const to = copy.querySelectorAll('.mermaid-svg');
  from.forEach((holder, i) => {
    const shadow = holder.shadowRoot;
    const target = to[i];
    if (shadow && target) target.attachShadow({ mode: 'open' }).innerHTML = shadow.innerHTML;
  });
  return copy;
}

export interface PrintCopyOptions {
  article: HTMLElement;
  /** Current theme, and how to switch it (stylesheets + features). */
  theme: () => [ThemeMode, Appearance, Palette];
  /** Without a palette: GitHub (print is always GitHub light). */
  setTheme: (mode: ThemeMode, appearance: Appearance, palette?: Palette) => void;
  /** Resolves once the diagrams are drawn. */
  diagramsIdle: () => Promise<void>;
}

export async function printCopy(o: PrintCopyOptions): Promise<PrintCopy> {
  const [mode, appearance, palette] = o.theme();
  const forced = mode !== 'light' || appearance !== 'light' || palette !== 'github';
  if (forced) o.setTheme('light', 'light');
  try {
    await o.diagramsIdle();
    const { css, fonts } = collectCss(o.article.ownerDocument);
    return { css, fonts, article: copyArticle(o.article) };
  } finally {
    if (forced) o.setTheme(mode, appearance, palette);
  }
}
