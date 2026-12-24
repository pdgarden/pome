// @vitest-environment happy-dom
/**
 * Color palettes (EDITOR_SPEC §10, RENDERING_SPEC §3): theme resolution
 * (mode × appearance × palette). The themes' colors: `themes/themes.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { isThemeName, Theme, type Appearance, type Palette } from './theme';

describe('theme resolution', () => {
  it('entry → <html data-theme data-palette>, listeners on change only', () => {
    const t = new Theme('github-light');
    const seen: [string, Appearance, Palette][] = [];
    t.subscribe((m, a, p) => seen.push([m, a, p]));
    const root = document.documentElement;
    expect(root.dataset.theme).toBe('light');
    expect(root.dataset.palette).toBe('github');
    t.set('solarized-light');
    expect(root.dataset.palette).toBe('solarized');
    expect(t.palette).toBe('solarized');
    t.set('github-dark');
    expect(root.dataset.theme).toBe('dark');
    expect(root.dataset.palette).toBe('github');
    t.set('solarized-dark');
    expect(root.dataset.palette).toBe('solarized');
    // `system`: the OS side (light under happy-dom), GitHub, media left alone.
    t.set('system');
    expect(seen.map((s) => s.join(' '))).toEqual([
      'light light github',
      'light light solarized',
      'dark dark github',
      'dark dark solarized',
      'auto light github',
    ]);
    // Nothing changed: no notification.
    t.set('system');
    expect(seen).toHaveLength(5);
  });

  it('theme values of the settings', () => {
    expect(isThemeName('system')).toBe(true);
    expect(isThemeName('solarized-dark')).toBe(true);
    expect(isThemeName('dark')).toBe(false);
    expect(isThemeName('auto')).toBe(false);
  });
});
