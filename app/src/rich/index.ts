/**
 * The Rich view's extension (RICH_SPEC §2, §4, §5, §8), loaded on first use
 * (E §13.1): decorations from `decorate.ts` for the viewport, rebuilt in
 * the update that moves the selection (no frame shows a cursor inside a
 * hidden marker) and only mapped while an IME composes; task checkbox
 * clicks; complex blocks from the render (`blocks.ts`, fed by `render.ts`);
 * inline math and images; the stylesheet (`rich.css`) scoped to `.cm-rich`.
 */
import { isolateHistory } from '@codemirror/commands';
import { foldable, foldedRanges, foldEffect, syntaxTree, unfoldEffect } from '@codemirror/language';
import { type EditorState, type Extension, type Line, StateEffect } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import { themeFor } from '../../preview/mermaid';
import { Zoom } from '../../preview/zoom';
import type { Block, ResourceResolver } from '../bridge';
import type { PreviewCaches } from '../lru';
import type { Appearance, Palette } from '../theme';
import { type BlockEnv, type RichBlocks, redrawBlocks, richBlocks, setBlocks } from './blocks';
import { richDecorations } from './decorate';
import { Engines, type EnginesOptions } from './engines';
import { activeGridFrom, richGrid } from './grid';
import { tableAsSource } from '../md-table';
import type { DrawEnv } from './hydrate';
import { ImageWidget, imageSource, MathWidget } from './inline-widgets';
import { placeBlocks } from './place';
import './rich.css';
import '../themes/rich.gen.css';

export { createRichRender, type RichRender } from './render';
import { createRichRender, type RichRender } from './render';
import { convertFileSrc } from '@tauri-apps/api/core';
import type { Banners } from '../banners';
import { revealAll } from '../editor-display';

/** Emoji shortcodes (`tada` → 🎉) from the render's table (`emoji_shortcodes`); `null` = none. */
export type EmojiLookup = (names: string[]) => Promise<(string | null)[]>;

const emojiLoaded = StateEffect.define<null>();

class Emojis {
  private readonly known = new Map<string, string | null>();
  private readonly pending = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly lookup: EmojiLookup | null) {}

  get(name: string, view: EditorView): string | undefined {
    const hit = this.known.get(name);
    if (hit !== undefined) return hit ?? undefined;
    if (this.lookup && !this.pending.has(name)) {
      this.pending.add(name);
      this.timer ??= setTimeout(() => this.fetch(view), 0);
    }
    return undefined;
  }

  private fetch(view: EditorView): void {
    this.timer = null;
    const names = [...this.pending];
    if (!this.lookup || !names.length) return;
    this.lookup(names).then(
      (found) => {
        names.forEach((n, i) => {
          this.known.set(n, found[i] ?? null);
          this.pending.delete(n);
        });
        // Redraw with them (the view may have closed meanwhile).
        if (view.dom.isConnected) view.dispatch({ effects: emojiLoaded.of(null) });
      },
      () => {
        for (const n of names) {
          this.known.set(n, null);
          this.pending.delete(n);
        }
      },
    );
  }
}

/** Task box at the start of a list line (after quotes and the marker): its `[ ]` offset. */
const TASK = /^[ \t]*(?:>[ \t]?)*[ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]+\[([ xX])\]/;

/** A click on a task's checkbox toggles `[ ]` ↔ `[x]`: one transaction, one undo step (§5). */
function toggleTaskAt(view: EditorView, pos: number): boolean {
  const line = view.state.doc.lineAt(pos);
  const m = TASK.exec(line.text);
  if (!m || view.state.readOnly) return false;
  const at = line.from + m[0].length - 2;
  view.dispatch({
    changes: { from: at, to: at + 1, insert: m[1] === ' ' ? 'x' : ' ' },
    annotations: isolateHistory.of('full'),
    userEvent: 'input.toggle',
  });
  return true;
}

/** A heading line's section: folded, open, or `null` (nothing to fold). */
function sectionFolded(state: EditorState, line: Line): boolean | null {
  const r = foldable(state, line.from, line.to);
  if (!r) return null;
  let folded = false;
  foldedRanges(state).between(r.from, r.from, (a, b) => {
    if (a === r.from && b === r.to) folded = true;
  });
  return folded;
}

/** The chevron of a heading folds / unfolds its section (§9), the cursor left alone. */
function toggleSectionAt(view: EditorView, pos: number): boolean {
  const line = view.state.doc.lineAt(pos);
  const effects: StateEffect<unknown>[] = [];
  foldedRanges(view.state).between(line.to, line.to, (from, to) => {
    if (from === line.to) effects.push(unfoldEffect.of({ from, to }));
  });
  if (!effects.length) {
    const r = foldable(view.state, line.from, line.to);
    if (!r) return false;
    effects.push(foldEffect.of(r));
  }
  view.dispatch({ effects });
  return true;
}

const foldClicks = EditorView.domEventHandlers({
  mousedown(e, view) {
    const chevron = (e.target as HTMLElement | null)?.closest?.('.cm-rich-fold');
    if (!chevron || e.button !== 0) return false;
    e.preventDefault();
    return toggleSectionAt(view, view.posAtDOM(chevron));
  },
});

const taskClicks = EditorView.domEventHandlers({
  mousedown(e, view) {
    const box = (e.target as HTMLElement | null)?.closest?.('.cm-rich-task');
    if (!box || e.button !== 0) return false;
    // The cursor stays where it is (the source doesn't open).
    e.preventDefault();
    return toggleTaskAt(view, view.posAtDOM(box));
  },
  click(e) {
    // The native checkbox doesn't toggle itself: the source decides.
    if ((e.target as HTMLElement | null)?.closest?.('.cm-rich-task')) e.preventDefault();
    return false;
  },
});

/** The Rich decorations of the visible ranges. */
function decorationsPlugin(emojis: Emojis, env: DrawEnv, blocks: RichBlocks): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = this.build(view);
      }
      update(u: ViewUpdate): void {
        if (u.view.composing) {
          // Never rebuilt mid-composition (dead keys, IME): only mapped (32).
          this.decorations = this.decorations.map(u.changes);
          return;
        }
        if (
          u.docChanged ||
          u.selectionSet ||
          u.viewportChanged ||
          syntaxTree(u.startState) !== syntaxTree(u.state) ||
          u.startState.facet(revealAll) !== u.state.facet(revealAll) ||
          foldedRanges(u.startState) !== foldedRanges(u.state) ||
          u.transactions.some((tr) =>
            tr.effects.some(
              (e) =>
                e.is(emojiLoaded) || e.is(setBlocks) || e.is(redrawBlocks) || e.is(tableAsSource),
            ),
          )
        )
          this.decorations = this.build(u.view);
      }
      build(view: EditorView): DecorationSet {
        const res = view.state.field(blocks.field, false)?.res ?? null;
        const blockRemote = env.blockRemote();
        return Decoration.set(
          richDecorations(view.state, view.visibleRanges, {
            grid: activeGridFrom(view.state),
            revealAll: view.state.facet(revealAll),
            folded: (line) => sectionFolded(view.state, line),
            emoji: (n) => emojis.get(n, view),
            math: (tex, display, popup) => new MathWidget(tex, display, env, popup),
            image: res
              ? (src, alt, block) =>
                  new ImageWidget(imageSource(src, res, blockRemote), alt, block, env)
              : undefined,
          }),
          true,
        );
      }
    },
    { decorations: (p) => p.decorations },
  );
}

export interface RichOptions {
  emoji: EmojiLookup | null;
  /** The window's preview caches (Temml, Mermaid), shared with its Previews. */
  caches: PreviewCaches;
  /** Remote images held back (`preview.remoteImages: "block"`, not loaded in this window). */
  blockRemote: () => boolean;
  /** The app's appearance and palette (Mermaid's theme). */
  appearance: () => [Appearance, Palette];
  loadRemoteImages: () => void;
  /** `Mod+Click` on a link inside a block widget (the follow-link rules, E §5.6). */
  followHref: (view: EditorView, href: string, at: number) => void;
  /** The preview's pause threshold (complex blocks stay source above it). */
  largeFile: number;
  perfLog?: (line: string) => void;
  /** Engine loaders (fakes in tests; the lazy chunks otherwise). */
  engines?: Pick<EnginesOptions, 'math' | 'mermaid'>;
}

/** The window's Rich parts (one Rich extension per window). */
let current: { blocks: RichBlocks; zoom: Zoom } | null = null;

/** The zoom viewer of the Preview, in the main window; `Esc` closes it. */
function mainZoom(): Zoom {
  const zoom = new Zoom({ diagramSvg: () => null });
  zoom.useIn(document, document.body);
  return zoom;
}

function openZoom(zoom: Zoom, node: HTMLImageElement | SVGSVGElement): boolean {
  if (node instanceof HTMLImageElement) {
    if (!zoom.openImage(node)) return false;
  } else {
    const vb = node.viewBox.baseVal;
    const r = node.getBoundingClientRect();
    const copy = node.cloneNode(true) as SVGSVGElement;
    copy.removeAttribute('style'); // Mermaid's max-width
    zoom.open(copy, vb?.width || r.width, vb?.height || r.height, 'diagram', node);
  }
  const onKey = (e: KeyboardEvent): void => {
    if (!zoom.isOpen) {
      window.removeEventListener('keydown', onKey, true);
      return;
    }
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    zoom.close();
    window.removeEventListener('keydown', onKey, true);
  };
  window.addEventListener('keydown', onKey, true);
  return true;
}

/**
 * The Rich extension: decorations, complex blocks, checkbox clicks, the
 * `cm-rich` class that scopes the stylesheet. One per window (the emoji
 * cache and the engines are shared by its tabs).
 */
export function richExtension(o: RichOptions): Extension {
  const zoom = mainZoom();
  const env: BlockEnv = {
    engines: new Engines({ ...o.engines, caches: o.caches, perfLog: o.perfLog }),
    blockRemote: o.blockRemote,
    mermaidTheme: () => themeFor(...o.appearance()),
    loadRemoteImages: o.loadRemoteImages,
    largeFile: o.largeFile,
    followHref: o.followHref,
    zoom: (node) => openZoom(zoom, node),
    perfLog: o.perfLog,
  };
  const blocks = richBlocks(env);
  current = { blocks, zoom };
  return [
    blocks.extension,
    richGrid(),
    decorationsPlugin(new Emojis(o.emoji), env, blocks),
    taskClicks,
    foldClicks,
    imageClicks(env),
    EditorView.editorAttributes.of({ class: 'cm-rich' }),
  ];
}

/** Double-click on an inline image zooms it; a single click reveals it after the delay. */
function imageClicks(env: BlockEnv): Extension {
  let pending: ReturnType<typeof setTimeout> | null = null;
  return EditorView.domEventHandlers({
    mousedown(e, view) {
      const t = e.target instanceof Element ? e.target : null;
      const box = t?.closest('.cm-rich-img');
      if (!t || !box || e.button !== 0 || t.closest('.cm-rich-remote')) return false;
      const img = box.querySelector('img');
      if (!img || e.metaKey || e.ctrlKey) return false;
      e.preventDefault();
      if (pending) clearTimeout(pending);
      pending = null;
      if (e.detail > 1) return true;
      pending = setTimeout(() => {
        pending = null;
        if (!box.isConnected) return;
        view.dispatch({ selection: { anchor: view.posAtDOM(box) }, userEvent: 'select.pointer' });
        view.focus();
      }, 350);
      return true;
    },
    dblclick(e) {
      const img = (e.target instanceof Element ? e.target : null)?.closest('.cm-rich-img img');
      if (!(img instanceof HTMLImageElement)) return false;
      if (pending) clearTimeout(pending);
      pending = null;
      e.preventDefault();
      return env.zoom(img);
    },
  });
}

/** A render of `text` for the tab shown in `view` (Rich): its blocks placed in the current text. */
export function applyRender(
  view: EditorView,
  text: string,
  blocks: readonly Block[],
  res: ResourceResolver,
): void {
  if (!current || view.state.field(current.blocks.field, false) === undefined) return;
  const placed = placeBlocks(text, blocks, view.state.doc.toString());
  view.dispatch({ effects: setBlocks.of({ blocks: placed, res }) });
}

export interface TabRenderOptions {
  /** The tab's document id (`pome-file://` serves its folder only). */
  doc: string;
  text: () => string;
  size: () => number;
  dir: () => string | null;
  file: () => string | null;
  /** The window's view while the tab is the active one, else `null`. */
  view: () => EditorView | null;
  banners: Pick<Banners, 'has' | 'show' | 'hide'>;
  /** A whole-document render on a stream (`preview.ts` `renderDocument`). */
  render: (stream: string, text: string) => Promise<{ blocks: Block[]; renderMs: number } | null>;
  largeFile: number;
  perfLog?: (line: string) => void;
}

/** A tab's Rich render (`render.ts`), its results applied to the tab's state, its large-file banner. */
export function createTabRender(o: TabRenderOptions): RichRender {
  const res: ResourceResolver = {
    get dir() {
      return o.dir();
    },
    get file() {
      return o.file();
    },
    // The document id first: `resources.rs` serves only its folder.
    url: (path) => convertFileSrc(`${o.doc}/${path}`, 'pome-file'),
  };
  return createRichRender({
    text: o.text,
    size: o.size,
    largeFile: o.largeFile,
    // A stream of its own: the tab's preview never supersedes it.
    render: (text) => o.render(`rich:${o.doc}`, text),
    apply: (text, blocks) => {
      const v = o.view();
      if (v) applyRender(v, text, blocks, res);
    },
    large: (on) => {
      if (on === o.banners.has('rich-large')) return;
      if (on)
        o.banners.show('rich-large', {
          message: 'Large file: math, diagrams and tables are shown as source in Rich',
        });
      else o.banners.hide('rich-large');
    },
    perfLog: o.perfLog,
  });
}

/** The theme or the remote image choice changed: widgets drawn again. */
export function redraw(view: EditorView): void {
  if (!current || view.state.field(current.blocks.field, false) === undefined) return;
  view.dispatch({ effects: redrawBlocks.of(null) });
}

/**
 * Zooms the image written on source line `line` with target `href` (follow
 * link on an image in Rich); `false` if it isn't drawn.
 */
export function zoomImageAt(view: EditorView, line: number, href: string): boolean {
  if (!current) return false;
  const l = view.state.doc.line(Math.min(Math.max(line, 1), view.state.doc.lines));
  const imgs: HTMLImageElement[] = [];
  for (const el of view.contentDOM.querySelectorAll<HTMLImageElement>(
    '.cm-rich-img img, .cm-rich-block img',
  )) {
    const at = view.posAtDOM(el);
    if (at >= l.from && at <= l.to) imgs.push(el);
  }
  const name = href.split(/[\\/]/).pop() ?? '';
  const img = imgs.find((i) => decodeURIComponent(i.src).endsWith(name)) ?? imgs[0];
  return img ? openZoom(current.zoom, img) : false;
}

export { toggleTaskAt };
