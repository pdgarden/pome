/**
 * Inline widgets of the Rich view drawn from the source (RICH_SPEC §4):
 * `$x$` as Temml MathML (revealed: a small live popup under the source), and
 * images (`pome-file://` for local files, remote ones per
 * `preview.remoteImages`, an image alone on its line as its own line box).
 */
import type { EditorView } from '@codemirror/view';
import { WidgetType } from '@codemirror/view';
import { isRemote, localPath } from '../../preview/resources';
import type { ResourceResolver } from '../bridge';
import type { DrawEnv } from './hydrate';

export class MathWidget extends WidgetType {
  constructor(
    readonly tex: string,
    readonly display: boolean,
    readonly env: DrawEnv,
    /** Shown under the revealed source (a popup), not in its place. */
    readonly popup: boolean,
  ) {
    super();
  }
  override eq(o: MathWidget): boolean {
    return o.tex === this.tex && o.display === this.display && o.popup === this.popup;
  }
  override toDOM(view: EditorView): HTMLElement {
    const s = document.createElement('span');
    s.className = this.popup ? 'cm-rich-math-popup' : 'cm-rich-math';
    const apply = (): boolean => {
      const r = this.env.engines.tex(this.tex, this.display, () => {
        if (apply()) view.requestMeasure();
      });
      if (!r) {
        s.textContent = this.tex;
        s.classList.add('cm-rich-math-pending');
        return false;
      }
      s.classList.remove('cm-rich-math-pending');
      if ('html' in r) {
        // Temml's output from text with `trust: false`: MathML only.
        s.innerHTML = r.html;
        s.classList.remove('math-error');
        s.removeAttribute('title');
      } else {
        s.textContent = this.tex;
        s.classList.add('math-error');
        s.title = r.error;
      }
      return true;
    };
    apply();
    return s;
  }
  override ignoreEvent(): boolean {
    return false;
  }
}

/** Where an image's `src` loads from, as the Preview's resource rewrite (`resources.ts`). */
export type ImageSource = { url: string } | { blocked: string } | null;

export function imageSource(src: string, res: ResourceResolver, blockRemote: boolean): ImageSource {
  const s = src.trim();
  if (!s) return null;
  if (isRemote(s)) return blockRemote ? { blocked: s } : { url: s };
  if (/^data:image\//i.test(s)) return { url: s };
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[a-z]:[\\/]/i.test(s)) return null;
  const path = res.dir === null ? null : localPath(s, res.dir);
  return path === null ? null : { url: res.url(path) };
}

export class ImageWidget extends WidgetType {
  constructor(
    readonly source: ImageSource,
    readonly alt: string,
    /** Alone on its line: its own line box. */
    readonly block: boolean,
    readonly env: DrawEnv,
  ) {
    super();
  }
  override eq(o: ImageWidget): boolean {
    return (
      o.alt === this.alt &&
      o.block === this.block &&
      JSON.stringify(o.source) === JSON.stringify(this.source)
    );
  }
  override toDOM(view: EditorView): HTMLElement {
    const s = document.createElement('span');
    s.className = `cm-rich-img${this.block ? ' cm-rich-img-block' : ''}`;
    const src = this.source;
    if (src && 'url' in src) {
      const img = document.createElement('img');
      img.alt = this.alt;
      img.decoding = 'async';
      img.src = src.url;
      img.addEventListener('load', () => view.requestMeasure());
      img.addEventListener('error', () => {
        // The alt text in a dashed box (not WebKit's broken-image icon).
        img.remove();
        s.classList.add('cm-rich-img-broken');
        s.textContent = this.alt || 'image';
        s.title = 'Image not found';
        view.requestMeasure();
      });
      s.append(img);
    } else {
      // Blocked remote image or no source: the Preview's placeholder, with its action.
      s.classList.add('cm-rich-img-missing');
      s.textContent = this.alt || 'image';
      if (src && 'blocked' in src) {
        s.title = src.blocked;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'cm-rich-remote';
        b.textContent = 'Load remote images';
        b.addEventListener('mousedown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.env.loadRemoteImages();
        });
        s.append(b);
      }
    }
    return s;
  }
  override ignoreEvent(): boolean {
    return false;
  }
}
