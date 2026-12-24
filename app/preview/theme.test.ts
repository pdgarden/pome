import { describe, expect, it } from 'vitest';
import { otherSide, resolveTheme } from '../src/theme';
import { forcedMedia } from './theme';

describe('theme', () => {
  it('light / dark within the family, from system the side not shown', () => {
    for (const [from, to] of [
      ['github-light', 'github-dark'],
      ['solarized-dark', 'solarized-light'],
      ['catppuccin-latte', 'catppuccin-mocha'],
      ['catppuccin-mocha', 'catppuccin-latte'],
      ['flexoki-dark', 'flexoki-light'],
      ['gruvbox-light', 'gruvbox-dark'],
    ] as const)
      for (const osDark of [true, false]) expect(otherSide(from, osDark)).toBe(to);
    expect(otherSide('system', true)).toBe('github-light');
    expect(otherSide('system', false)).toBe('github-dark');
  });

  it('an entry whose name does not say its side', () => {
    expect(resolveTheme('catppuccin-latte', true)).toEqual({
      appearance: 'light',
      palette: 'catppuccin',
      mode: 'light',
    });
    expect(resolveTheme('catppuccin-mocha', false).appearance).toBe('dark');
  });

  it('system follows the OS with GitHub, the others ignore it', () => {
    expect(resolveTheme('system', true)).toEqual({
      appearance: 'dark',
      palette: 'github',
      mode: 'auto',
    });
    expect(resolveTheme('system', false)).toEqual({
      appearance: 'light',
      palette: 'github',
      mode: 'auto',
    });
    for (const osDark of [true, false]) {
      expect(resolveTheme('github-light', osDark)).toEqual({
        appearance: 'light',
        palette: 'github',
        mode: 'light',
      });
      expect(resolveTheme('github-dark', osDark)).toEqual({
        appearance: 'dark',
        palette: 'github',
        mode: 'dark',
      });
      expect(resolveTheme('solarized-light', osDark)).toEqual({
        appearance: 'light',
        palette: 'solarized',
        mode: 'light',
      });
      expect(resolveTheme('solarized-dark', osDark)).toEqual({
        appearance: 'dark',
        palette: 'solarized',
        mode: 'dark',
      });
    }
  });

  it('rewrites prefers-color-scheme media to force a side', () => {
    const dark = '(prefers-color-scheme: dark)';
    const light = '(prefers-color-scheme: light)';
    expect(forcedMedia(dark, 'auto')).toBe(dark);
    expect(forcedMedia(dark, 'dark')).toBe('all');
    expect(forcedMedia(light, 'dark')).toBe('not all');
    expect(forcedMedia(light, 'light')).toBe('all');
    expect(forcedMedia(dark, 'light')).toBe('not all');
  });
});
