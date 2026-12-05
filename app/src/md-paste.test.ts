import { describe, expect, it } from 'vitest';
import { encodeLinkPath, markdownFor, plainPaste, smartPaste } from './md-paste';
import { show, st } from './test-state';

const paste = (s: string, text: string): string | null => {
  const state = st(s);
  const spec = smartPaste(state, text);
  return spec ? show(state.update(spec).state) : null;
};

describe('smart paste (§5.3)', () => {
  it('a URL over a selection makes a link, at every selection', () => {
    expect(paste('see «docs» here', 'https://x.y/a')).toBe('see [docs](https://x.y/a)¦ here');
    expect(paste('«a» ¦ «b»', 'mailto:me@x.y')).toBe(
      '[a](mailto:me@x.y)¦ mailto:me@x.y¦ [b](mailto:me@x.y)¦',
    );
  });

  it('not without a selection, for non-URLs, several lines or in code', () => {
    expect(paste('a¦', 'https://x.y')).toBeNull();
    expect(paste('«a»', 'not a url')).toBeNull();
    expect(paste('«a»', 'https://x\nhttps://y')).toBeNull();
    expect(paste('`«a»`', 'https://x.y')).toBeNull();
    expect(paste('```\n«a»\n```', 'https://x.y')).toBeNull();
  });
});

describe('plain paste (Mod+Shift+V)', () => {
  it('inserts text as is; N lines into N cursors one per cursor', () => {
    let s = st('«a»');
    expect(show(s.update(plainPaste(s, 'https://x.y')).state)).toBe('https://x.y¦');
    s = st('¦\n¦');
    expect(show(s.update(plainPaste(s, 'one\ntwo')).state)).toBe('one¦\ntwo¦');
  });
});

describe('inserted files', () => {
  it('encodes what a destination can’t hold, keeps accents', () => {
    expect(encodeLinkPath('images/my pic (1).png')).toBe('images/my%20pic%20%281%29.png');
    expect(encodeLinkPath('café/日本.png')).toBe('café/日本.png');
    expect(encodeLinkPath('a#b?.md')).toBe('a%23b%3F.md');
  });

  it('images as ![](…), other files as [name](…)', () => {
    expect(
      markdownFor([
        { path: 'images/image-1.png', name: 'image-1.png', image: true },
        { path: '../spec v2.pdf', name: 'spec v2.pdf', image: false },
      ]),
    ).toBe('![](images/image-1.png)\n[spec v2.pdf](../spec%20v2.pdf)');
  });
});
