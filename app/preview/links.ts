/**
 * Links in the preview (EDITOR_SPEC §7). One delegated click handler; the
 * page never navigates:
 *
 * - `#anchor` scrolls the preview to it;
 * - a local markdown file (relative, absolute or `file:`, optional
 *   `#anchor`) opens in a tab of this window at that heading; the current
 *   file just scrolls to the anchor;
 * - `http(s)` / `mailto` open in the system browser / mail app;
 * - any other local file is revealed in Finder, never opened;
 * - anything else (unknown schemes) does nothing, with a toast.
 *
 * The Rust side checks each request again (`links.rs`).
 */
import { localPath } from './resources';
import type { Feature, Page } from './page';

export type LinkAction =
  | { kind: 'anchor'; id: string }
  | { kind: 'markdown'; path: string; anchor: string | null }
  | { kind: 'external'; url: string }
  | { kind: 'reveal'; path: string }
  | { kind: 'none'; reason: string };

const EXTERNAL = new Set(['http', 'https', 'mailto']);
const MARKDOWN = /\.(md|markdown|mdown|mkd|mkdn)$/i;
const SCHEME = /^([a-z][a-z0-9+.-]*):/i;
const DRIVE = /^[a-z]:[\\/]/i;

function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Splits `path#anchor`; the anchor is decoded, `null` when absent or empty. */
function splitHash(href: string): [string, string | null] {
  const i = href.indexOf('#');
  if (i < 0) return [href, null];
  const anchor = decode(href.slice(i + 1));
  return [href.slice(0, i), anchor || null];
}

/**
 * What a click on a link to `href` does, for a document at `file` (in
 * folder `dir`; both `null` when untitled).
 */
export function classifyLink(href: string, dir: string | null, file: string | null): LinkAction {
  const h = href.trim();
  if (!h) return { kind: 'none', reason: 'This link has no target' };
  if (h.startsWith('#')) {
    const id = decode(h.slice(1));
    return id ? { kind: 'anchor', id } : { kind: 'none', reason: 'This link has no target' };
  }
  if (h.startsWith('//')) return { kind: 'external', url: `https:${h}` };
  const scheme = DRIVE.test(h) ? null : SCHEME.exec(h)?.[1]?.toLowerCase();
  let path: string | null;
  let anchor: string | null;
  if (scheme && EXTERNAL.has(scheme)) return { kind: 'external', url: h };
  if (scheme === 'file') {
    let url: URL;
    try {
      url = new URL(h);
    } catch {
      return { kind: 'none', reason: 'This link is malformed' };
    }
    path = decode(url.pathname);
    if (/^\/[a-z]:\//i.test(path)) path = path.slice(1);
    anchor = url.hash ? decode(url.hash.slice(1)) || null : null;
  } else if (scheme) {
    return { kind: 'none', reason: `Links with “${scheme}:” aren’t opened` };
  } else {
    const [target, hash] = splitHash(h);
    anchor = hash;
    const absolute = target.startsWith('/') || DRIVE.test(target);
    if (dir === null && !absolute)
      return { kind: 'none', reason: 'Save the document to follow relative links' };
    path = localPath(target.replace(/\?.*$/, ''), dir ?? '/');
  }
  if (!path) return { kind: 'none', reason: 'This link is malformed' };
  if (MARKDOWN.test(path)) {
    if (file !== null && samePath(path, file))
      return anchor ? { kind: 'anchor', id: anchor } : { kind: 'none', reason: '' };
    return { kind: 'markdown', path, anchor };
  }
  return { kind: 'reveal', path };
}

function samePath(a: string, b: string): boolean {
  const norm = (p: string): string => p.replace(/\\/g, '/').replace(/\/+/g, '/');
  return norm(a) === norm(b);
}

const baseName = (path: string): string => path.replace(/\\/g, '/').split('/').pop() ?? path;

/** An element of the document with this id (UI ids of the page don't count). */
export function anchorTarget(article: HTMLElement, id: string): Element | null {
  for (const candidate of [id, `user-content-${id}`]) {
    const el = article.querySelector(
      `[id="${CSS.escape(candidate)}"], a[name="${CSS.escape(candidate)}"]`,
    );
    if (el) return el;
  }
  return null;
}

export class Links implements Feature {
  init(page: Page): void {
    const doc = page.doc;
    const linkOf = (e: Event): Element | null =>
      (e.target as Element | null)?.closest?.('a[href], area[href]') ?? null;
    // Never navigate: also middle clicks and links outside the article.
    doc.addEventListener('auxclick', (e) => {
      if (linkOf(e)) e.preventDefault();
    });
    doc.addEventListener('click', (e) => {
      const link = linkOf(e);
      if (!link) return;
      const handled = e.defaultPrevented; // TOC, heading anchors, toolbar…
      e.preventDefault();
      const inDocument = page.article.contains(link) || link.closest('#mdv-pop') !== null;
      if (handled || e.button !== 0 || !inDocument) return;
      this.follow(page, link.getAttribute('href') ?? '');
    });
  }

  follow(page: Page, href: string): void {
    const r = page.resources;
    const action = classifyLink(href, r?.dir ?? null, r?.file ?? null);
    const app = page.app();
    const failed = (what: string) => (e: unknown) => page.toast(`${what}: ${String(e)}`);
    // The kind only: a link target is document content (E §13.6).
    page.perfLog(`link · ${action.kind}`);
    switch (action.kind) {
      case 'anchor': {
        const el = anchorTarget(page.article, action.id);
        if (el) el.scrollIntoView();
        else page.toast(`No “#${action.id}” in this document`);
        return;
      }
      case 'external':
        app?.openExternal(action.url).catch(failed('Couldn’t open the link'));
        return;
      case 'markdown':
        app?.openMarkdown(action.path, action.anchor).catch(failed('Couldn’t open the file'));
        return;
      case 'reveal':
        app
          ?.reveal(action.path)
          .then(() => page.toast(`“${baseName(action.path)}” shown in Finder`))
          .catch(failed('Couldn’t show the file'));
        return;
      case 'none':
        if (action.reason) page.toast(action.reason);
        return;
    }
  }
}
