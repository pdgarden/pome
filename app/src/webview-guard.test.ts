import { describe, expect, it } from 'vitest';
import { isWebviewShortcut, type KeyLike } from './webview-guard';

function key(k: string, mods: Partial<KeyLike> = {}): KeyLike {
  const code = /^[a-z]$/i.test(k) ? `Key${k.toUpperCase()}` : '';
  return { key: k, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods };
}

describe('isWebviewShortcut', () => {
  it('blocks reload, print, find on macOS', () => {
    for (const k of ['r', 'p', 'f'])
      expect(isWebviewShortcut(key(k, { metaKey: true }), true)).toBe(true);
    expect(isWebviewShortcut(key('R', { metaKey: true, shiftKey: true }), true)).toBe(true);
    expect(isWebviewShortcut(key('F5'), true)).toBe(true);
  });

  it('uses Ctrl on Windows / Linux', () => {
    expect(isWebviewShortcut(key('r', { ctrlKey: true }), false)).toBe(true);
    expect(isWebviewShortcut(key('r', { metaKey: true }), false)).toBe(false);
  });

  it('matches the physical key on non-Latin layouts', () => {
    const cyrillicR = { ...key('к', { metaKey: true }), code: 'KeyR' };
    expect(isWebviewShortcut(cyrillicR, true)).toBe(true);
  });

  it('blocks browser zoom and history keys', () => {
    expect(isWebviewShortcut(key('=', { metaKey: true }), true)).toBe(true);
    expect(isWebviewShortcut(key('[', { metaKey: true }), true)).toBe(true);
    expect(isWebviewShortcut(key('ArrowLeft', { altKey: true }), false)).toBe(true);
  });

  it('leaves editing keys alone', () => {
    expect(isWebviewShortcut(key('s', { metaKey: true }), true)).toBe(false);
    expect(isWebviewShortcut(key('z', { metaKey: true }), true)).toBe(false);
    expect(isWebviewShortcut(key('ArrowLeft', { altKey: true }), true)).toBe(false); // word left on macOS
    expect(isWebviewShortcut(key('r'), true)).toBe(false);
  });
});
