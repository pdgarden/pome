import { describe, expect, it } from 'vitest';
import { appearance, nextMode } from '../src/theme';
import { forcedMedia } from './theme';

describe('theme', () => {
  it('cycles auto → light → dark', () => {
    expect(nextMode('auto')).toBe('light');
    expect(nextMode('light')).toBe('dark');
    expect(nextMode('dark')).toBe('auto');
  });

  it('auto follows the OS, forced modes ignore it', () => {
    expect(appearance('auto', true)).toBe('dark');
    expect(appearance('auto', false)).toBe('light');
    expect(appearance('light', true)).toBe('light');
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
