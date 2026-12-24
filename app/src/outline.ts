/**
 * The outline panel (EDITOR_SPEC §5.6): the h1–h3 of the source on the left
 * of the Editor and Rich, with the look of the Preview's sidebar
 * (RENDERING_SPEC §6), the section of the cursor marked. Loaded when first
 * shown; `main.ts` decides when that is (`placeOutline`).
 *
 * Nothing is parsed on a keystroke: positions are mapped through the edit,
 * and the list is read again once typing pauses, in short slices on a big
 * document (CodeMirror itself stops parsing a little after the viewport).
 */
import { ensureSyntaxTree, language, syntaxTree } from '@codemirror/language';
import type { ChangeDesc } from '@codemirror/state';
import type { EditorView, ViewUpdate } from '@codemirror/view';
import { headingsIn, jumpTo, type SourceHeading } from './headings';
import { tocHeadings, tocTree, type TocNode } from './toc-tree';
import { OutlineResizer, type ResizeHost } from './outline-resize';
import './outline.css';

/** The list is read again this long after the last edit (ms). */
export const REFRESH_MS = 150;
/** Parsing time per slice, and the pause between two (ms). */
const SLICE_MS = 15;
const SLICE_GAP_MS = 15;
/** Recenter the current section when it gets this close to an edge (px). */
const EDGE = 48;

/** Equal signatures = same list on screen (positions don't matter). */
export function outlineSignature(listed: readonly SourceHeading[]): string {
  return listed.map((h) => `${h.level}\u0001${h.text}`).join('\u0002');
}

/**
 * Index of the current section: the last listed heading starting at or
 * before `lineEnd` (the end of the cursor's line), `-1` before the first one.
 */
export function currentSection(starts: readonly number[], lineEnd: number): number {
  let lo = 0;
  let hi = starts.length; // first index with start > lineEnd
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((starts[mid] ?? 0) <= lineEnd) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/** Heading positions after an edit; text typed right before a heading pushes it. */
export function mapStarts(starts: readonly number[], changes: ChangeDesc): number[] {
  return starts.map((p) => changes.mapPos(p, 1));
}

export interface OutlineHost extends ResizeHost {
  focusEditor: () => void;
  perfLog: (line: string) => void;
}

export class Outline {
  private readonly body: HTMLElement;
  private readonly resizer: OutlineResizer;
  private shown = false;
  /** The document changed since the list was read. */
  private stale = true;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The list on screen; `null`: nothing read from this document yet. */
  private signature: string | null = null;
  /** Rows and their headings' positions, in document order. */
  private rows: HTMLButtonElement[] = [];
  private starts: number[] = [];
  private active: HTMLButtonElement | null = null;
  /** Times the list was rebuilt (tests). */
  builds = 0;

  constructor(
    private readonly root: HTMLElement,
    private readonly view: EditorView,
    private readonly host: OutlineHost,
  ) {
    const title = document.createElement('h2');
    title.textContent = 'Contents';
    this.body = document.createElement('div');
    root.replaceChildren(title, this.body);
    this.resizer = new OutlineResizer(root, host);
    // The editor keeps the focus (its cursor doesn't blink out on a click).
    root.addEventListener('mousedown', (e) => e.preventDefault());
    root.addEventListener('click', (e) => {
      const row = (e.target as Element).closest('button');
      const start = row ? this.starts[this.rows.indexOf(row)] : undefined;
      if (start !== undefined) this.jump(start);
    });
  }

  /** The panel's width in this layout, `0` when it is hidden. */
  setWidth(width: number): void {
    this.resizer.place(width);
    const shown = width > 0;
    if (shown === this.shown) return;
    this.shown = shown;
    if (!shown) clearTimeout(this.timer);
    else if (this.stale) this.refresh();
    else this.mark(true);
  }

  /** Another document is in the view (tab switch): its own list, at once. */
  documentChanged(): void {
    this.signature = null;
    this.stale = true;
    if (this.shown) this.refresh();
  }

  update(u: ViewUpdate): void {
    if (u.docChanged) this.starts = mapStarts(this.starts, u.changes);
    // The tree alone changes with the language, or as the parser goes on.
    if (u.docChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) {
      this.stale = true;
      if (this.shown) this.schedule(REFRESH_MS);
    }
    if (this.shown && (u.docChanged || u.selectionSet)) this.mark();
  }

  private schedule(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.refresh(), ms);
  }

  private refresh(): void {
    clearTimeout(this.timer);
    const { state } = this.view;
    const tree = ensureSyntaxTree(state, state.doc.length, SLICE_MS);
    if (!tree && state.facet(language)) {
      // Not parsed to the end: the first headings meanwhile, or the list there was.
      if (this.signature === null) this.show(headingsIn(state, syntaxTree(state)));
      this.schedule(SLICE_GAP_MS);
      return;
    }
    this.stale = false;
    this.show(tree ? headingsIn(state, tree) : []);
  }

  private show(headings: SourceHeading[]): void {
    const listed = tocHeadings(headings);
    this.starts = listed.map((h) => h.from);
    const signature = outlineSignature(listed);
    if (signature === this.signature) {
      this.mark();
      return;
    }
    const first = this.signature === null;
    this.signature = signature;
    this.builds++;
    this.rows = [];
    this.active = null;
    if (listed.length) this.body.replaceChildren(this.list(tocTree(listed)));
    else {
      const none = document.createElement('p');
      none.textContent = 'No headings';
      this.body.replaceChildren(none);
    }
    if (first) this.root.scrollTop = 0;
    this.host.perfLog(`outline · ${listed.length} headings`);
    this.mark(true);
  }

  /** Document content: `textContent` only, never HTML. */
  private list(nodes: TocNode<SourceHeading>[]): HTMLUListElement {
    const ul = document.createElement('ul');
    for (const n of nodes) {
      const row = document.createElement('button');
      row.type = 'button';
      row.tabIndex = -1; // go to heading (`Mod+Shift+O`) is the keyboard's way
      row.textContent = n.heading.text || '(empty heading)';
      row.title = n.heading.text;
      this.rows.push(row);
      const li = document.createElement('li');
      li.append(row);
      if (n.children.length) li.append(this.list(n.children));
      ul.append(li);
    }
    return ul;
  }

  /** Marks the cursor's section, kept visible in the panel; `instant`: not animated. */
  private mark(instant = false): void {
    const { state } = this.view;
    const end = state.doc.lineAt(state.selection.main.head).to;
    const row = this.rows[currentSection(this.starts, end)] ?? null;
    if (row === this.active && !instant) return;
    this.active?.removeAttribute('aria-current');
    row?.setAttribute('aria-current', 'true');
    this.active = row;
    if (row) this.reveal(row, instant);
  }

  private reveal(row: HTMLElement, instant: boolean): void {
    const r = row.getBoundingClientRect();
    const p = this.root.getBoundingClientRect();
    if (r.top >= p.top + EDGE && r.bottom <= p.bottom - EDGE) return;
    const still = instant || matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.root.scrollTo({
      top: this.root.scrollTop + r.top - p.top - p.height / 2,
      behavior: still ? 'instant' : 'smooth',
    });
  }

  /** A folded section around the heading opens: its fold state follows the cursor. */
  private jump(start: number): void {
    this.view.dispatch(jumpTo(this.view.state, start));
    this.host.focusEditor();
  }
}
