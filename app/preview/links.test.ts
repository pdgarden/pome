// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { classifyLink } from './links';
import { blockRemoteImages, rewriteResources, unblockRemoteImages } from './resources';

const dir = '/Users/me/my notes';
const file = `${dir}/README.md`;
const c = (href: string, d: string | null = dir, f: string | null = file) =>
  classifyLink(href, d, f);

describe('classifyLink', () => {
  it('anchors scroll the preview', () => {
    expect(c('#install')).toEqual({ kind: 'anchor', id: 'install' });
    expect(c('#caf%C3%A9')).toEqual({ kind: 'anchor', id: 'café' });
    expect(c('#').kind).toBe('none');
  });

  it('local markdown files open in pome, with their anchor', () => {
    expect(c('docs/guide.md')).toEqual({
      kind: 'markdown',
      path: `${dir}/docs/guide.md`,
      anchor: null,
    });
    expect(c('../other.markdown#usage')).toEqual({
      kind: 'markdown',
      path: '/Users/me/other.markdown',
      anchor: 'usage',
    });
    expect(c('/abs/x.MD')).toEqual({ kind: 'markdown', path: '/abs/x.MD', anchor: null });
    expect(c('my%20file.md')).toEqual({
      kind: 'markdown',
      path: `${dir}/my file.md`,
      anchor: null,
    });
    expect(c('file:///tmp/a%20b.md#x')).toEqual({
      kind: 'markdown',
      path: '/tmp/a b.md',
      anchor: 'x',
    });
  });

  it('a link to the current file just scrolls', () => {
    expect(c('README.md#api')).toEqual({ kind: 'anchor', id: 'api' });
    expect(c('./README.md')).toEqual({ kind: 'none', reason: '' });
  });

  it('web and mail links go to the system', () => {
    expect(c('https://x.org/a?b#c')).toEqual({ kind: 'external', url: 'https://x.org/a?b#c' });
    expect(c('HTTP://x.org')).toEqual({ kind: 'external', url: 'HTTP://x.org' });
    expect(c('mailto:a@b.c')).toEqual({ kind: 'external', url: 'mailto:a@b.c' });
    expect(c('//cdn.org/x')).toEqual({ kind: 'external', url: 'https://cdn.org/x' });
  });

  it('other local files are revealed, never opened', () => {
    expect(c('other.html')).toEqual({ kind: 'reveal', path: `${dir}/other.html` });
    expect(c('scripts/run.sh')).toEqual({ kind: 'reveal', path: `${dir}/scripts/run.sh` });
    expect(c('file:///etc/hosts')).toEqual({ kind: 'reveal', path: '/etc/hosts' });
  });

  it('unknown schemes and empty links do nothing', () => {
    expect(c('vscode://open').kind).toBe('none');
    expect(c('javascript:alert(1)').kind).toBe('none');
    expect(c('').kind).toBe('none');
  });

  it('relative links of an untitled document do nothing', () => {
    expect(c('a.md', null, null).kind).toBe('none');
    expect(c('/abs/a.md', null, null)).toEqual({
      kind: 'markdown',
      path: '/abs/a.md',
      anchor: null,
    });
  });
});

describe('remote images', () => {
  const url = (p: string) => `pome-file://localhost${p}`;
  const parse = (html: string): DocumentFragment => {
    const t = document.createElement('template');
    t.innerHTML = html;
    return t.content;
  };

  it('every image is lazy and decoded async', () => {
    const root = parse('<p><img src="a.png"><img src="https://x.org/b.png"></p>');
    rewriteResources(root, { dir: '/d', file: null, url });
    for (const img of root.querySelectorAll('img')) {
      expect(img.getAttribute('loading')).toBe('lazy');
      expect(img.getAttribute('decoding')).toBe('async');
    }
  });

  it('blocks src and srcset of remote images, keeping their size, and loads them back', () => {
    const root = parse(
      '<img src="https://x.org/badge.svg" width="90" height="20" alt="ci">' +
        '<img src="local.png" srcset="local.png 1x, https://x.org/b@2x.png 2x">' +
        '<img src="//cdn.org/c.png">' +
        '<img src="data:image/png;base64,AA">' +
        '<picture><source srcset="https://x.org/d.webp"><img src="d.png"></picture>',
    );
    rewriteResources(root, { dir: '/d', file: null, url }, { blockRemote: true });
    const [badge, mixed, cdn, data, inPicture] = root.querySelectorAll('img');
    expect(badge?.hasAttribute('src')).toBe(false);
    expect(badge?.getAttribute('data-remote-src')).toBe('https://x.org/badge.svg');
    expect(badge?.getAttribute('width')).toBe('90');
    expect(badge?.classList.contains('remote-blocked')).toBe(true);
    // A mixed srcset is held whole, its local entries already resolved.
    expect(mixed?.getAttribute('data-remote-srcset')).toBe(
      'pome-file://localhost/d/local.png 1x, https://x.org/b@2x.png 2x',
    );
    expect(cdn?.classList.contains('remote-blocked')).toBe(true);
    expect(data?.getAttribute('src')).toBe('data:image/png;base64,AA');
    expect(inPicture?.getAttribute('src')).toBe('pome-file://localhost/d/d.png');
    expect(root.querySelector('source')?.hasAttribute('srcset')).toBe(false);

    unblockRemoteImages(root);
    expect(badge?.getAttribute('src')).toBe('https://x.org/badge.svg');
    expect(badge?.classList.contains('remote-blocked')).toBe(false);
    expect(root.querySelector('source')?.getAttribute('srcset')).toBe('https://x.org/d.webp');
    expect(root.querySelector('[data-remote-src], [data-remote-srcset]')).toBeNull();
  });

  it('allowed by default', () => {
    const root = parse('<img src="https://x.org/a.png">');
    rewriteResources(root, { dir: '/d', file: null, url });
    expect(root.querySelector('img')?.getAttribute('src')).toBe('https://x.org/a.png');
    expect(blockRemoteImages(root)).toBe(1);
  });

  it('blocks remote video, audio, posters, sources and tracks, and loads them back', () => {
    const root = document.createElement('div');
    const html =
      '<video src="https://x.org/a.mp4" poster="https://x.org/a.png" width="320"></video>' +
      '<video src="b.mp4" poster="//x.org/b.png"></video>' +
      '<audio><source src="https://x.org/c.ogg"><source src="c.mp3"></audio>' +
      '<video src="d.mp4"><track src="http://x.org/d.vtt"></video>' +
      '<audio src="e.mp3"></audio>';
    const fragment = parse(html);
    rewriteResources(fragment, { dir: '/d', file: null, url }, { blockRemote: true });
    root.append(fragment);
    expect(root.innerHTML).not.toMatch(/ (src|poster)="(https?:)?\/\//);
    const [a, b, c, d, e] = root.querySelectorAll<HTMLMediaElement>('video, audio');
    expect(a?.getAttribute('data-remote-poster')).toBe('https://x.org/a.png');
    expect(a?.getAttribute('width')).toBe('320');
    // The local parts stay.
    expect(b?.getAttribute('src')).toBe('pome-file://localhost/d/b.mp4');
    expect(c?.children[1]?.getAttribute('src')).toBe('pome-file://localhost/d/c.mp3');
    const blocked = [a, b, c, d, e].map((m) => m?.classList.contains('remote-blocked'));
    expect(blocked).toEqual([true, true, true, true, false]);

    const loaded: Element[] = [];
    for (const m of root.querySelectorAll<HTMLMediaElement>('video, audio'))
      m.load = () => void loaded.push(m);
    unblockRemoteImages(root);
    expect(loaded).toEqual([a, b, c, d]);
    expect(a?.getAttribute('src')).toBe('https://x.org/a.mp4');
    expect(a?.getAttribute('poster')).toBe('https://x.org/a.png');
    expect(c?.children[0]?.getAttribute('src')).toBe('https://x.org/c.ogg');
    expect(d?.children[0]?.getAttribute('src')).toBe('http://x.org/d.vtt');
    expect(root.querySelector('.remote-blocked')).toBeNull();
    expect(root.innerHTML).not.toContain('data-remote');

    // The setting changed on a page already shown: downloads are stopped.
    document.body.append(root);
    loaded.length = 0;
    expect(blockRemoteImages(root)).toBe(4);
    expect(loaded).toEqual([a, b, c, d]);
    root.remove();
  });
});
