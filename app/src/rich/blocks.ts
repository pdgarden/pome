/**
 * Complex blocks of the Rich view (RICH_SPEC §2, §5 "Replaced blocks", §6
 * stage 1): display math, Mermaid, tables, raw HTML and front matter drawn
 * from the render's sanitized HTML, as block widgets replacing their source
 * lines. A `StateField` (block decorations spanning lines can't come from a
 * view plugin, 32):
 *
 * - a render result (`setBlocks`) gives the blocks placed in the current
 *   text (`place.ts`: same source only);
 * - an edit touching a block makes it stale: styled source until the next
 *   render (no stale widget); other blocks are mapped;
 * - a block touched by any selection range shows its source (revealed);
 *   math and Mermaid add their drawn result under it (live with each render,
 *   the last good diagram while one fails);
 * - widgets compare by render key: a block unchanged between renders keeps
 *   its DOM (no redraw, no Temml / Mermaid run).
 *
 * `↑` / `↓` enter a replaced block's first / last source line (CodeMirror
 * moves over a block widget as one unit, 32); a click on a widget puts the
 * cursor at its start; `Mod+Click` on a link inside follows it; a
 * double-click on a diagram or image opens the zoom viewer.
 */
import {
  type EditorState,
  type Extension,
  Prec,
  type Range,
  StateEffect,
  StateField,
} from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, keymap, WidgetType } from '@codemirror/view';
import type { ResourceResolver } from '../bridge';
import { type DrawEnv, drawDiagram, drawHtml, drawMath, svgOf } from './hydrate';
import type { PlacedBlock, RichKind } from './place';
import { touches } from './decorate';
import { cellPosition } from './grid';

export interface BlockEnv extends DrawEnv {
  /** Above this length complex blocks stay source (the preview's pause threshold, §10). */
  largeFile: number;
  /** `Mod+Click` on a link inside a widget (the source's follow-link rules). */
  followHref: (view: EditorView, href: string, at: number) => void;
  /** Opens the zoom viewer on an image / a diagram's SVG. */
  zoom: (node: HTMLImageElement | SVGSVGElement) => boolean;
  perfLog?: (line: string) => void;
}

interface Item extends PlacedBlock {
  /** Its lines were edited since the render: styled source until the next one. */
  stale: boolean;
}

interface BlocksValue {
  items: readonly Item[];
  res: ResourceResolver | null;
  deco: DecorationSet;
  /** Which items are revealed / replaced (rebuilt only when it changes). */
  sig: string;
}

/** A render's blocks for this document, placed in the current text. */
export const setBlocks = StateEffect.define<{
  blocks: readonly PlacedBlock[];
  res: ResourceResolver;
}>();
/** The window's drawing changed (theme, remote images): every widget redrawn. */
export const redrawBlocks = StateEffect.define<null>();

/** Heights measured per key (CodeMirror's estimate before a widget is drawn). */
const heights = new Map<string, number>();

function measure(view: EditorView, dom: HTMLElement, key: string): void {
  view.requestMeasure({
    read: () => dom.getBoundingClientRect().height / (view.scaleY || 1),
    write: (h) => {
      if (h > 0) {
        if (heights.size > 2000) heights.clear();
        heights.set(key, h);
      }
    },
  });
}

/**
 * `<details>` left open (front matter, HTML) stay open when their widget is
 * drawn again (reveal and back, an edit, a theme switch). Keyed by kind of
 * block and summary text, so an edit of the body keeps the state.
 */
const openDetails = new Set<string>();

function keepOpen(dom: HTMLElement): void {
  const seen = new Map<string, number>();
  for (const d of dom.querySelectorAll('details')) {
    const label = d.querySelector(':scope > summary')?.textContent?.trim() ?? '';
    const n = seen.get(label) ?? 0;
    seen.set(label, n + 1);
    const id = `${dom.dataset.kind}\u0000${label}\u0000${n}`;
    if (openDetails.has(id)) d.open = true;
    d.addEventListener('toggle', () => {
      if (d.open) {
        if (openDetails.size > 500) openDetails.clear();
        openDetails.add(id);
      } else openDetails.delete(id);
    });
  }
}

/** The drawn block, standing for its source lines. */
class BlockWidget extends WidgetType {
  constructor(
    readonly item: PlacedBlock,
    readonly env: BlockEnv,
    readonly res: ResourceResolver,
    readonly gen: number,
    readonly lines: number,
  ) {
    super();
  }
  override eq(o: BlockWidget): boolean {
    return o.item.key === this.item.key && o.item.kind === this.item.kind && o.gen === this.gen;
  }
  override get estimatedHeight(): number {
    return heights.get(this.item.key) ?? this.lines * 22;
  }
  override toDOM(view: EditorView): HTMLElement {
    const k = this.item.kind;
    const dom = drawHtml(
      this.item.html,
      `cm-rich-block cm-rich-block-${k}`,
      this.env,
      this.res,
      () => {
        view.requestMeasure();
        measure(view, dom, this.item.key);
      },
    );
    dom.dataset.kind = k;
    if (k === 'html' || k === 'meta') keepOpen(dom);
    if (k === 'mermaid')
      dom.setAttribute('aria-label', `Mermaid diagram, ${this.lines} lines of source`);
    measure(view, dom, this.item.key);
    return dom;
  }
  override updateDOM(dom: HTMLElement, view: EditorView): boolean {
    // A diagram whose source changed: redrawn in place, the old one shown
    // until the new one is ready (no flicker).
    if (this.item.kind !== 'mermaid' || dom.dataset.kind !== 'mermaid') return false;
    const box = dom.querySelector<HTMLElement>('div.mermaid');
    const src = new DOMParser()
      .parseFromString(this.item.html, 'text/html')
      .querySelector('pre.mermaid-src')?.textContent;
    if (!box || src === undefined) return false;
    const pre = box.querySelector(':scope > pre.mermaid-src');
    if (pre) pre.textContent = src;
    drawDiagram(box, src, this.env, () => view.requestMeasure(), true);
    return true;
  }
  override ignoreEvent(): boolean {
    return false;
  }
}

/**
 * Under a revealed math or Mermaid block: the drawn result of its source as
 * last rendered (live with each render; a failing diagram keeps the last
 * good one).
 */
class ResultWidget extends WidgetType {
  constructor(
    readonly item: PlacedBlock,
    readonly env: BlockEnv,
    readonly gen: number,
  ) {
    super();
  }
  override eq(o: ResultWidget): boolean {
    return o.item.key === this.item.key && o.gen === this.gen;
  }
  override get estimatedHeight(): number {
    return heights.get(`r${this.item.key}`) ?? 40;
  }
  override toDOM(view: EditorView): HTMLElement {
    const dom = document.createElement('div');
    dom.className = `cm-rich-result cm-rich-result-${this.item.kind}`;
    dom.dataset.kind = this.item.kind;
    this.fill(dom, view, false);
    return dom;
  }
  override updateDOM(dom: HTMLElement, view: EditorView): boolean {
    if (dom.dataset.kind !== this.item.kind) return false;
    this.fill(dom, view, true);
    return true;
  }
  private fill(dom: HTMLElement, view: EditorView, keep: boolean): void {
    const changed = (): void => {
      view.requestMeasure();
      measure(view, dom, `r${this.item.key}`);
    };
    const parsed = new DOMParser().parseFromString(this.item.html, 'text/html').body;
    if (this.item.kind === 'math') {
      const m = parsed.querySelector('.math[data-math]');
      const prev = dom.firstElementChild;
      if (!m) return;
      const next = document.createElement('div');
      next.className = 'math';
      next.dataset.math = 'display';
      next.textContent = m.textContent;
      drawMath(next.parentElement ?? wrap(next), this.env, changed);
      // A formula with an error keeps the last good one (as diagrams).
      if (
        keep &&
        prev &&
        next.classList.contains('math-error') &&
        !prev.classList.contains('math-error')
      ) {
        prev.setAttribute('title', next.title);
        return;
      }
      dom.replaceChildren(next);
    } else {
      const src = parsed.querySelector('pre.mermaid-src')?.textContent ?? '';
      let box = dom.querySelector<HTMLElement>(':scope > div.mermaid');
      if (!box) {
        box = document.createElement('div');
        box.className = 'mermaid';
        dom.append(box);
      }
      drawDiagram(box, src, this.env, changed, true);
    }
    changed();
  }
  override ignoreEvent(): boolean {
    return false;
  }
}

/** A detached parent, so `drawMath` finds the element itself. */
function wrap(el: HTMLElement): HTMLElement {
  const p = document.createElement('div');
  p.append(el);
  return p;
}

/** Window drawing generation (theme, remote images): part of widget equality. */
let generation = 0;

function blocksField(env: BlockEnv): StateField<BlocksValue> {
  const build = (
    state: EditorState,
    v: Omit<BlocksValue, 'deco' | 'sig'>,
    force: boolean,
    prev: BlocksValue | null,
  ): BlocksValue => {
    if (state.doc.length > env.largeFile || !v.res) return { ...v, deco: Decoration.none, sig: '' };
    const sel = state.selection.ranges;
    const shown = v.items.map((it) =>
      it.stale
        ? touches(sel, it.from, it.to)
          ? 's'
          : '-'
        : touches(sel, it.from, it.to)
          ? 'r'
          : 'w',
    );
    const sig = shown.join('');
    if (!force && prev && prev.sig === sig) return { ...v, deco: prev.deco, sig };
    const res = v.res;
    const out: Range<Decoration>[] = [];
    v.items.forEach((it, i) => {
      const how = shown[i];
      const lines = state.doc.lineAt(it.to).number - state.doc.lineAt(it.from).number + 1;
      if (how === 'w')
        out.push(
          Decoration.replace({
            widget: new BlockWidget(it, env, res, generation, lines),
            block: true,
          }).range(it.from, it.to),
        );
      else if ((how === 'r' || how === 's') && (it.kind === 'math' || it.kind === 'mermaid'))
        out.push(
          Decoration.widget({
            widget: new ResultWidget(it, env, generation),
            block: true,
            side: 1,
          }).range(it.to),
        );
    });
    return { ...v, deco: Decoration.set(out, true), sig };
  };

  return StateField.define<BlocksValue>({
    create: () => ({ items: [], res: null, deco: Decoration.none, sig: '' }),
    update(value, tr) {
      let items = value.items;
      let res = value.res;
      let force = false;
      if (tr.docChanged) {
        items = items.map((it) => {
          const touched = tr.changes.touchesRange(it.from, it.to) !== false;
          const from = tr.changes.mapPos(it.from, -1);
          const to = Math.max(from, tr.changes.mapPos(it.to, 1));
          return { ...it, from, to, stale: it.stale || touched };
        });
        // Positions moved: rebuilt (a few blocks; unchanged widgets keep their DOM).
        force = true;
      }
      for (const e of tr.effects) {
        if (e.is(setBlocks)) {
          items = e.value.blocks.map((b) => ({ ...b, stale: false }));
          res = e.value.res;
          force = true;
        } else if (e.is(redrawBlocks)) {
          generation++;
          force = true;
        }
      }
      if (!force && !tr.selection) return value;
      return build(tr.state, { items, res }, force, value);
    },
    provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
  });
}

/** The placed blocks of a state (tests, arrows). */
export function blocksOf(state: EditorState, field: StateField<BlocksValue>): readonly Item[] {
  return state.field(field, false)?.items ?? [];
}

/**
 * `↓` / `↑` into a replaced block: its first / last source line (revealed
 * by the cursor), never over it as one unit (32). Plain arrows, one cursor.
 */
function arrows(field: StateField<BlocksValue>): Extension {
  const move =
    (forward: boolean) =>
    (view: EditorView): boolean => {
      const { state } = view;
      const sel = state.selection;
      if (sel.ranges.length !== 1 || !sel.main.empty) return false;
      const v = state.field(field, false);
      if (!v || v.deco === Decoration.none) return false;
      const head = sel.main.head;
      const line = state.doc.lineAt(head);
      const moved = view.moveVertically(sel.main, forward);
      if (forward ? moved.head <= line.to : moved.head >= line.from) return false;
      const next = forward ? line.number + 1 : line.number - 1;
      if (next < 1 || next > state.doc.lines) return false;
      const target = state.doc.line(next);
      const replaced = v.items.find(
        (it) =>
          !it.stale &&
          !touches(sel.ranges, it.from, it.to) &&
          (forward ? it.from === target.from : it.to === target.to),
      );
      if (!replaced) return false;
      const land = forward ? target : state.doc.lineAt(replaced.to);
      const pos = Math.min(land.from + (head - line.from), land.to);
      view.dispatch({ selection: { anchor: pos }, scrollIntoView: true, userEvent: 'select' });
      return true;
    };
  return Prec.high(
    keymap.of([
      { key: 'ArrowDown', run: move(true) },
      { key: 'ArrowUp', run: move(false) },
    ]),
  );
}

const DOUBLE_CLICK_MS = 350;

/** Clicks on widgets: the cursor at the block's start, links, zoom. */
function clicks(env: BlockEnv): Extension {
  let pending: ReturnType<typeof setTimeout> | null = null;
  const place = (view: EditorView, dom: Element, target?: Element): void => {
    let at = view.posAtDOM(dom);
    // A table's cell: the cursor at the end of that cell's content (the grid, §6).
    const cell = dom.classList.contains('cm-rich-block-table') ? target?.closest('td, th') : null;
    if (cell instanceof HTMLTableCellElement) {
      const tr = cell.parentElement as HTMLTableRowElement;
      const row = tr.parentElement?.tagName === 'THEAD' ? 0 : tr.sectionRowIndex + 1;
      at = cellPosition(view.state, at, row, cell.cellIndex) ?? at;
    }
    view.dispatch({ selection: { anchor: at }, userEvent: 'select.pointer' });
    view.focus();
  };
  return EditorView.domEventHandlers({
    mousedown(e, view) {
      const t = e.target instanceof Element ? e.target : null;
      const dom = t?.closest('.cm-rich-block, .cm-rich-result');
      if (!t || !dom || e.button !== 0) return false;
      if (t.closest('.cm-rich-remote')) return true;
      const a = t.closest('a[href]');
      if (a && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        env.followHref(view, a.getAttribute('href') ?? '', view.posAtDOM(dom));
        return true;
      }
      // Summaries open / close their `<details>` (front matter, HTML): handled
      // here, so CodeMirror doesn't move the cursor into the block (which
      // reveals its source before the click can toggle it).
      if (t.closest('summary')) {
        if (pending) clearTimeout(pending);
        pending = null;
        return true;
      }
      e.preventDefault();
      if (dom.classList.contains('cm-rich-result')) {
        view.focus();
        return true;
      }
      // An image or diagram may be double-clicked (zoom): the source opens after the delay.
      const zoomable = t.closest('img, div.mermaid.drawn');
      if (pending) clearTimeout(pending);
      if (zoomable && e.detail === 1) {
        pending = setTimeout(() => {
          pending = null;
          if (dom.isConnected) place(view, dom);
        }, DOUBLE_CLICK_MS);
        return true;
      }
      if (zoomable && e.detail > 1) return true;
      place(view, dom, t);
      return true;
    },
    dblclick(e) {
      const t = e.target instanceof Element ? e.target : null;
      if (!t?.closest('.cm-rich-block, .cm-rich-result')) return false;
      const img = t.closest('img');
      const box = t.closest('div.mermaid');
      const node = img ?? (box ? svgOf(box) : null);
      if (!node) return false;
      if (pending) clearTimeout(pending);
      pending = null;
      e.preventDefault();
      env.zoom(node);
      return true;
    },
  });
}

export interface RichBlocks {
  extension: Extension;
  field: StateField<BlocksValue>;
}

/** The complex blocks extension of one window. */
export function richBlocks(env: BlockEnv): RichBlocks {
  const field = blocksField(env);
  return { field, extension: [field, arrows(field), clicks(env)] };
}

export type { Item as RichItem, RichKind };
