/**
 * Theme definitions (EDITOR_SPEC §10): the generated stylesheets are up to
 * date (`npm run gen:themes` writes them), every theme of the list has its
 * colors, text is readable.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveTheme, THEMES, type Appearance } from '../theme';
import { COLORS, type CustomPalette, type ThemeColors } from './colors';
import { stylesheets } from './css';
import { mermaidVariables } from './mermaid';

const ROOT = resolve(import.meta.dirname, '../../..');

const themes = (Object.keys(COLORS) as CustomPalette[]).flatMap((palette) =>
  (['light', 'dark'] as const).map((a): [string, ThemeColors, CustomPalette, Appearance] => [
    `${palette} ${a}`,
    COLORS[palette][a],
    palette,
    a,
  ]),
);

/** WCAG relative luminance of `#rrggbb`. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [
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

describe('generated stylesheets', () => {
  it.each(Object.entries(stylesheets()))('%s is up to date', (file, css) => {
    const path = resolve(ROOT, file);
    if (process.env.UPDATE_THEMES) writeFileSync(path, css);
    expect(existsSync(path) && readFileSync(path, 'utf8') === css, 'run npm run gen:themes').toBe(
      true,
    );
  });

  it('every token a theme overrides exists in the default stylesheets, and none is missing', () => {
    const names = (css: string): string[] => [
      ...new Set([...css.matchAll(/^\s*(--[\w-]+):/gm)].map((m) => m[1] as string)),
    ];
    const shell = readFileSync(resolve(ROOT, 'app/src/shell.css'), 'utf8');
    const dark = shell.slice(shell.indexOf(":root[data-theme='dark'] {"));
    expect(names(stylesheets()['app/src/themes/shell.gen.css'] as string).sort()).toEqual(
      names(dark.slice(0, dark.indexOf('}'))).sort(),
    );
  });
});

describe('theme colors', () => {
  it('every theme of the list has its colors, and the other way round', () => {
    const listed = THEMES.map((t) => resolveTheme(t, false))
      .filter((t) => t.palette !== 'github')
      .map((t) => `${t.palette} ${t.appearance}`);
    expect(listed.sort()).toEqual(themes.map(([name]) => name).sort());
  });

  it('the settings allow the same themes (`THEMES` in settings.rs)', () => {
    const schema = JSON.parse(
      readFileSync(resolve(ROOT, 'src-tauri/tests/settings-schema.json'), 'utf8'),
    ) as { properties: { theme: { enum: string[] } } };
    expect(schema.properties.theme.enum).toEqual(THEMES);
  });

  it.each(themes)('%s: every color is #rrggbb', (_, c) => {
    for (const [name, v] of Object.entries(c))
      if (name !== 'overrides') expect(v, name).toMatch(/^#[0-9a-f]{6}$/);
  });

  it.each(themes)('%s: text and muted text ≥ 4.5:1', (_, c) => {
    expect(contrast(c.fg, c.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c.muted, c.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c.fg, c.ui)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(themes.filter(([, , p]) => p !== 'solarized'))(
    '%s: Mermaid writes readable text on its boxes, notes and tasks',
    (_, c, palette, a) => {
      const v = mermaidVariables(palette, a) as Record<string, string>;
      for (const box of ['mainBkg', 'noteBkgColor', 'activeTaskBkgColor', 'doneTaskBkgColor'])
        expect(contrast(c.fg, v[box] as string), box).toBeGreaterThanOrEqual(4.5);
    },
  );
});
