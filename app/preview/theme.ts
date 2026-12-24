/**
 * Theme inside the preview iframe (RENDERING_SPEC §3), ported from mdv's
 * `header.html`: `auto` keeps the stylesheets' `prefers-color-scheme` rules;
 * `light` / `dark` force one side by rewriting every such media rule (and
 * `<link media>`) to `all` / `not all`. The app calls `setTheme` once the
 * page's stylesheets are loaded and before the iframe is shown, so a forced
 * theme never flashes.
 */
import type { Appearance, Palette, ThemeMode } from '../src/theme';

type MediaRef = [media: MediaList, original: string];
type LinkRef = [link: HTMLLinkElement, original: string];

let rules: MediaRef[] | null = null;
let links: LinkRef[] = [];

function collect(): MediaRef[] {
  const found: MediaRef[] = [];
  const walk = (list: CSSRuleList): void => {
    for (const r of list) {
      if (r instanceof CSSMediaRule) {
        if (/prefers-color-scheme/.test(r.media.mediaText))
          found.push([r.media, r.media.mediaText]);
        walk(r.cssRules);
      }
    }
  };
  for (const sheet of document.styleSheets) {
    try {
      walk(sheet.cssRules);
    } catch {
      // Not readable (never for the app's own sheets).
    }
  }
  links = [
    ...document.querySelectorAll<HTMLLinkElement>('link[media*="prefers-color-scheme"]'),
  ].map((l) => [l, l.media]);
  return found;
}

/** `all` / `not all` for a rule written for the dark or light side. */
export function forcedMedia(original: string, m: ThemeMode): string {
  if (m === 'auto') return original;
  return /dark/.test(original) === (m === 'dark') ? 'all' : 'not all';
}

/**
 * `appearance` is resolved by the app (the OS side in `auto`), which also
 * calls again when the OS theme changes, so `data-theme` (read by the
 * highlight / Mermaid themes later) always matches the shell.
 */
export function setTheme(m: ThemeMode, appearance: Appearance, palette: Palette = 'github'): void {
  rules ??= collect();
  for (const [media, original] of rules) media.mediaText = forcedMedia(original, m);
  for (const [link, original] of links) link.media = forcedMedia(original, m);
  document.documentElement.dataset.theme = appearance;
  // Not GitHub (EDITOR_SPEC §10): `css/themes.gen.css` overrides the tokens
  // and highlight.js colors under `[data-palette][data-theme]`.
  document.documentElement.dataset.palette = palette;
  document.documentElement.style.colorScheme = appearance;
}
