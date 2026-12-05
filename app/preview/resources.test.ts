// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { localPath, rewriteResources } from './resources';

describe('localPath', () => {
  const dir = '/Users/me/my notes';

  it('resolves relative paths against the folder', () => {
    expect(localPath('img/a.png', dir)).toBe('/Users/me/my notes/img/a.png');
    expect(localPath('./a%20b.png', dir)).toBe('/Users/me/my notes/a b.png');
    expect(localPath('a b.png', dir)).toBe('/Users/me/my notes/a b.png');
    expect(localPath('a.png?x=1#y', dir)).toBe('/Users/me/my notes/a.png');
    expect(localPath('../up.png', dir)).toBe('/Users/me/up.png');
    expect(localPath('/abs/a.png', dir)).toBe('/abs/a.png');
  });

  it('normalizes escapes past the root (refused later by the Rust side)', () => {
    expect(localPath('../../../../../etc/passwd', dir)).toBe('/etc/passwd');
  });

  it('leaves non-local references alone', () => {
    for (const src of [
      'https://x.org/a.png',
      'data:image/png;base64,AA',
      '#top',
      '//cdn/a.png',
      '',
    ]) {
      expect(localPath(src, dir)).toBeNull();
    }
  });

  it('handles Windows folders', () => {
    expect(localPath('img\\a.png', 'C:\\docs')).toBe('C:/docs/img/a.png');
    expect(localPath('C:\\x\\a.png', 'C:\\docs')).toBe('C:\\x\\a.png');
  });
});

describe('rewriteResources', () => {
  const url = (p: string): string => `pome-file://localhost/${encodeURIComponent(p)}`;

  function fragment(html: string): HTMLElement {
    const div = document.createElement('div');
    div.innerHTML = html;
    return div;
  }

  it('rewrites relative media and keeps remote ones', () => {
    const root = fragment(
      '<img src="a.png"><img src="https://x.org/b.png"><video src="v.mp4" poster="p.jpg"></video>' +
        '<img srcset="s1.png 1x, https://x.org/s2.png 2x">',
    );
    rewriteResources(root, { dir: '/d', file: null, url });
    const imgs = root.querySelectorAll('img');
    expect(imgs[0]?.getAttribute('src')).toBe(url('/d/a.png'));
    expect(imgs[1]?.getAttribute('src')).toBe('https://x.org/b.png');
    expect(imgs[2]?.getAttribute('srcset')).toBe(`${url('/d/s1.png')} 1x, https://x.org/s2.png 2x`);
    const video = root.querySelector('video');
    expect(video?.getAttribute('src')).toBe(url('/d/v.mp4'));
    expect(video?.getAttribute('poster')).toBe(url('/d/p.jpg'));
  });

  it('drops relative references of an untitled document', () => {
    const root = fragment('<img src="a.png"><img src="https://x.org/b.png">');
    rewriteResources(root, { dir: null, file: null, url });
    const imgs = root.querySelectorAll('img');
    expect(imgs[0]?.hasAttribute('src')).toBe(false);
    expect(imgs[1]?.getAttribute('src')).toBe('https://x.org/b.png');
  });
});
