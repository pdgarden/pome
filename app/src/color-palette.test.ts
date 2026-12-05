// @vitest-environment happy-dom
/**
 * Color palettes (EDITOR_SPEC §10, RENDERING_SPEC §3): theme resolution
 * (mode × appearance × palette) and the contrast of the Solarized text tokens.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isPalette, Theme, type Appearance, type Palette } from './theme';

describe('theme resolution', () => {
  it('mode × appearance × palette → <html data-theme data-palette>', () => {
    const t = new Theme('light');
    const seen: [string, Appearance, Palette][] = [];
    t.subscribe((m, a, p) => seen.push([m, a, p]));
    const root = document.documentElement;
    expect(root.dataset.theme).toBe('light');
    expect(root.dataset.palette).toBe('github');
    t.set('light', { light: 'solarized', dark: 'github' });
    expect(root.dataset.palette).toBe('solarized');
    expect(t.palette).toBe('solarized');
    // The dark appearance uses its own palette.
    t.set('dark');
    expect(root.dataset.theme).toBe('dark');
    expect(root.dataset.palette).toBe('github');
    t.set('dark', { light: 'solarized', dark: 'solarized' });
    expect(root.dataset.palette).toBe('solarized');
    expect(seen.map((s) => s.join(' '))).toEqual([
      'light light github',
      'light light solarized',
      'dark dark github',
      'dark dark solarized',
    ]);
    // Nothing changed: no notification.
    t.set('dark', { light: 'solarized', dark: 'solarized' });
    expect(seen).toHaveLength(4);
  });

  it('palette values of the settings', () => {
    expect(isPalette('github')).toBe(true);
    expect(isPalette('solarized')).toBe(true);
    expect(isPalette('monokai')).toBe(false);
  });
});

/** WCAG relative luminance of `#rrggbb`. */
function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [
    number,
    number,
    number,
  ];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

/** The `--name: #hex` tokens of the first CSS rule whose selector is exactly `selector`. */
function tokens(file: string, selector: string): Record<string, string> {
  const css = readFileSync(resolve(__dirname, '..', file), 'utf8');
  const at = css.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`${selector} not in ${file}`);
  const body = css.slice(at, css.indexOf('}', at));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi))
    out[m[1] as string] = m[2] as string;
  return out;
}

describe('Solarized contrast (text ≥ 4.5:1)', () => {
  const light = ":root[data-palette='solarized']";
  const dark = ":root[data-palette='solarized'][data-theme='dark']";

  it('shell: text and muted text on the background', () => {
    const l = tokens('src/shell.css', light);
    const d = { ...l, ...tokens('src/shell.css', dark) };
    for (const t of [l, d]) {
      expect(contrast(t.fg as string, t.bg as string)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t['muted-fg'] as string, t.bg as string)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.fg as string, t['ui-bg'] as string)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('preview: prose and muted text on the page', () => {
    for (const theme of ['light', 'dark']) {
      const sel = `:root[data-palette='solarized'][data-theme='${theme}']`;
      const page = tokens('preview/css/solarized.css', sel);
      const body = tokens('preview/css/solarized.css', `${sel} .markdown-body`);
      for (const fg of [page.fg, page.muted, body['fgColor-default'], body['fgColor-muted']])
        expect(contrast(fg as string, page['page-bg'] as string)).toBeGreaterThanOrEqual(4.5);
      expect(body['bgColor-default']).toBe(page['page-bg']);
    }
  });
});
