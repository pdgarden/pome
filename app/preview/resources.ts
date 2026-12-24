import type { ResourceResolver } from '../src/bridge';

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const DRIVE = /^[a-z]:[\\/]/i;

function fileUrlOfDir(dir: string): string {
  const parts = dir.replace(/\\/g, '/').split('/').map(encodeURIComponent);
  const path = parts.join('/').replace(/\/?$/, '/');
  return `file://${path.startsWith('/') ? '' : '/'}${path}`;
}

/**
 * Absolute file path that a `src` of a document in `dir` points to, or `null`
 * when it isn't a local file reference (remote URL, `data:`, `#anchor`…).
 * `..` and percent-escapes are resolved; whether the file may be served is
 * decided by the Rust side (`resources.rs`).
 */
export function localPath(src: string, dir: string): string | null {
  const s = src.trim();
  if (!s || s.startsWith('#') || s.startsWith('//')) return null;
  if (DRIVE.test(s)) return s;
  if (SCHEME.test(s)) return null;
  let url: URL;
  try {
    url = new URL(s, fileUrlOfDir(dir));
  } catch {
    return null;
  }
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  // `/C:/docs/a.png` → `C:/docs/a.png` (Windows, step 26 hardens this).
  return /^\/[a-z]:\//i.test(path) ? path.slice(1) : path;
}

/** True for a reference to a local file (relative or absolute path). */
function isLocal(src: string): boolean {
  const s = src.trim();
  return !!s && !s.startsWith('#') && !s.startsWith('//') && (DRIVE.test(s) || !SCHEME.test(s));
}

const ATTRS: [selector: string, attr: string][] = [
  ['img[src]', 'src'],
  ['video[src]', 'src'],
  ['video[poster]', 'poster'],
  ['audio[src]', 'src'],
  ['source[src]', 'src'],
  ['track[src]', 'src'],
];

function rewrite(value: string, r: ResourceResolver): string | null {
  if (!isLocal(value)) return value;
  const path = r.dir === null ? null : localPath(value, r.dir);
  return path === null ? null : r.url(path);
}

/** `http(s)` or protocol-relative: loaded from the network (EDITOR_SPEC §7). */
export function isRemote(src: string): boolean {
  return /^(https?:)?\/\//i.test(src.trim());
}

/** Where a blocked image or player keeps its remote URLs until loaded. */
const HELD: [attr: string, held: string][] = [
  ['src', 'data-remote-src'],
  ['srcset', 'data-remote-srcset'],
  ['poster', 'data-remote-poster'],
];

/** The remote URLs of an `srcset`. */
function remoteInSrcset(srcset: string): boolean {
  return srcset.split(',').some((e) => isRemote(e.trim().split(/\s+/)[0] ?? ''));
}

function hold(el: Element, attr: string, held: string): void {
  const v = el.getAttribute(attr);
  if (v === null) return;
  el.setAttribute(held, v);
  el.removeAttribute(attr);
}

/**
 * Holds back the remote images and media of `root` (`preview.remoteImages:
 * "block"`): their URLs move to `data-remote-*`, and the `img` / `video` /
 * `audio` gets the class `remote-blocked` (a placeholder keeping `width` /
 * `height`). Returns how many were blocked. Done before the fragment enters
 * the page: no request.
 */
export function blockRemoteImages(root: ParentNode): number {
  let n = 0;
  for (const el of root.querySelectorAll('img, picture > source')) {
    const src = el.getAttribute('src');
    const srcset = el.getAttribute('srcset');
    const remote = (src !== null && isRemote(src)) || (srcset !== null && remoteInSrcset(srcset));
    if (!remote) continue;
    for (const [attr, held] of HELD) hold(el, attr, held);
    if (el.tagName === 'IMG') {
      el.classList.add('remote-blocked');
      n++;
    }
  }
  for (const media of root.querySelectorAll<HTMLMediaElement>('video, audio')) {
    let blocked = false;
    // One URL at a time: a local file with a remote poster still plays.
    for (const el of [media, ...media.querySelectorAll('source, track')]) {
      for (const [attr, held] of HELD) {
        if (!isRemote(el.getAttribute(attr) ?? '')) continue;
        hold(el, attr, held);
        blocked = true;
      }
    }
    if (!blocked) continue;
    media.classList.add('remote-blocked');
    n++;
    // Already in the page (setting changed): stops the download under way.
    if (media.isConnected) media.load();
  }
  return n;
}

/** Loads the images and media held back by `blockRemoteImages`. */
export function unblockRemoteImages(root: ParentNode): void {
  // `source` first: an `img` re-evaluates its `picture` when its `src` comes back.
  for (const sel of ['source, track', 'img, video, audio']) {
    for (const el of root.querySelectorAll(sel)) {
      for (const [attr, held] of HELD) hold(el, held, attr);
      if (!el.classList.contains('remote-blocked')) continue;
      el.classList.remove('remote-blocked');
      // A player doesn't look again at its `<source>`s by itself.
      if (el instanceof HTMLMediaElement) el.load();
    }
  }
}

export interface RewriteOptions {
  /** Remote images and media held back (`preview.remoteImages: "block"`). */
  blockRemote?: boolean;
}

/**
 * Points relative image / media references at `pome-file://` (§7). Done on
 * the parsed fragment before it enters the page, so the browser never
 * requests them against the app's own origin. Without a folder (untitled
 * document), relative references are dropped. Every image loads lazily and
 * decodes off the main thread (§13.1); remote ones may be held back.
 */
export function rewriteResources(
  root: ParentNode,
  r: ResourceResolver,
  o: RewriteOptions = {},
): void {
  for (const img of root.querySelectorAll('img')) {
    img.setAttribute('loading', 'lazy');
    img.setAttribute('decoding', 'async');
  }
  for (const [selector, attr] of ATTRS) {
    for (const el of root.querySelectorAll(selector)) {
      const next = rewrite(el.getAttribute(attr) ?? '', r);
      if (next === null) el.removeAttribute(attr);
      else el.setAttribute(attr, next);
    }
  }
  for (const el of root.querySelectorAll('img[srcset], source[srcset]')) {
    const entries = (el.getAttribute('srcset') ?? '').split(',').flatMap((entry) => {
      const [url = '', ...descriptor] = entry.trim().split(/\s+/);
      const next = rewrite(url, r);
      return next === null || !url ? [] : [[next, ...descriptor].join(' ')];
    });
    if (entries.length) el.setAttribute('srcset', entries.join(', '));
    else el.removeAttribute('srcset');
  }
  // After the rewrite: held `srcset`s keep their local entries resolved.
  if (o.blockRemote) blockRemoteImages(root);
}
