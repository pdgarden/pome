/**
 * Status bar (EDITOR_SPEC §10), 24 px: window bar (§4.1), chord hint, selection info, cursor position, dirty /
 * read-only indicator, indentation, encoding, line endings, view switcher (the current view's name: a click opens
 * the views menu, Rich gate G1), color theme (a click: the themes menu). Items run commands;
 * more items come with their features. Buttons never take focus, so the
 * focused pane (and the `when` contexts) stay as they are.
 */
import type { View } from './layout';
import { THEME_LABEL, type ThemeName } from './theme';
import { visibleRange, windowNames, type WindowItem } from './window-bar';

export interface StatusState {
  /** Chord hint or message; `null` = none. */
  hint: string | null;
  line: number;
  col: number;
  selections: number;
  dirty: boolean;
  readOnly: boolean;
  /** `UTF-8`, `UTF-8 with BOM`, `Windows 1252`… (`encodingLabel`). */
  encoding: string;
  eol: 'LF' | 'CRLF';
  view: View;
  theme: ThemeName;
  /** `sync.scroll` (§9), shown in Split only. */
  syncScroll: boolean;
  /** `Spaces: 2` / `Tab Size: 4` (§5.4). */
  indentation: string;
  /** `12 chars, 3 lines` (`selectionText`); `null` = no selection, or Preview view. */
  selection: string | null;
  /** Root folder of the window (§4.1), absolute; `''` = none. */
  root: string;
  /** Windows of the process in opening order (window bar, §4.1). */
  windows: WindowItem[];
  /** This window's label. */
  window: string;
}

export interface StatusBarOptions {
  run: (command: string) => void;
  /** Shortcut shown in a tooltip, if any. */
  keyFor: (command: string) => string | undefined;
  /** The view switcher was clicked: the menu of the views (§6). */
  viewMenu: () => void;
  /** The theme item was clicked: the menu of the color themes (§10). */
  themeMenu: () => void;
  /** Another window's item was clicked. */
  focusWindow: (label: string) => void;
  /** A window item was dragged to index `to` of the bar, counted without it. */
  moveWindow: (label: string, to: number) => void;
}

/** Names of the views (switcher, its menu). */
export const VIEW_LABELS: Record<View, string> = {
  editor: 'Editor',
  rich: 'Rich',
  split: 'Split',
  preview: 'Preview',
};

const TITLES: Record<string, string> = {
  'file.reopenWithEncoding': 'Reopen with encoding',
  'editor.changeIndentation': 'Indentation: spaces or tabs, size, convert',
  'file.toggleEol': 'Line endings: LF ↔ CRLF (applied on save)',
  'view.toggleScrollSync': 'Scroll the editor and the preview together',
  'window.switch': 'Switch window',
};

/** Smallest width of a window bar item, in characters (§10). */
const MIN_ITEM_CH = 8;

/** Share of the status bar the window bar may take (§10). */
const WINDOW_BAR_SHARE = 0.45;

/** Pointer travel before a press on a window item becomes a drag (px). */
const DRAG_START = 4;

/** `Ln 12, Col 4`, or `3 selections`. */
export function positionText(s: Pick<StatusState, 'line' | 'col' | 'selections'>): string {
  return s.selections > 1 ? `${s.selections} selections` : `Ln ${s.line}, Col ${s.col}`;
}

export class StatusBar {
  private readonly windowBar: HTMLElement;
  private readonly selection: HTMLElement;
  private windowState: Pick<StatusState, 'root' | 'windows' | 'window'> = {
    root: '',
    windows: [],
    window: '',
  };
  private windowsShown = '';
  /** A window item being dragged (§10); the bar isn't redrawn meanwhile. */
  private drag: {
    label: string;
    el: HTMLElement;
    pointer: number;
    x: number;
    moved: boolean;
    to: number;
    /** Index of the first shown item in the whole list. */
    start: number;
  } | null = null;
  private readonly hint: HTMLElement;
  private readonly position: HTMLElement;
  private readonly fileState: HTMLElement;
  private readonly indentation: HTMLButtonElement;
  private readonly encoding: HTMLButtonElement;
  private readonly eol: HTMLButtonElement;
  private readonly viewSwitch: HTMLButtonElement;
  private readonly theme: HTMLButtonElement;
  private readonly sync: HTMLButtonElement;
  private shown = '';

  constructor(
    private readonly bar: HTMLElement,
    private readonly o: StatusBarOptions,
  ) {
    this.windowBar = this.span('window-bar');
    this.hint = this.span('item hint');
    bar.append(Object.assign(document.createElement('span'), { className: 'spacer' }));
    this.selection = this.span('item selection');
    this.position = this.span('item position');
    this.fileState = this.span('item file-state');
    this.indentation = this.button('', 'editor.changeIndentation');
    this.encoding = this.button('', 'file.reopenWithEncoding');
    this.eol = this.button('', 'file.toggleEol');
    bar.append(this.indentation, this.encoding, this.eol);
    // Compact switcher (§6): the view's name, a click lists the views.
    const vs = document.createElement('button');
    vs.type = 'button';
    vs.tabIndex = -1;
    vs.className = 'view-switch';
    vs.title = 'View: choose Editor, Rich, Split or Preview';
    vs.setAttribute('aria-haspopup', 'menu');
    vs.addEventListener('click', () => o.viewMenu());
    this.viewSwitch = vs;
    bar.append(vs);
    this.sync = this.button('', 'view.toggleScrollSync');
    bar.append(this.sync);
    // Color theme (§10): the entry's name, a click lists the themes.
    const th = document.createElement('button');
    th.type = 'button';
    th.tabIndex = -1;
    th.className = 'theme-switch';
    th.setAttribute('aria-haspopup', 'menu');
    th.addEventListener('click', () => o.themeMenu());
    th.addEventListener('mouseenter', () => {
      const key = o.keyFor('theme.cycle');
      th.title = `Color theme${key ? ` (next: ${key})` : ''}`;
    });
    this.theme = th;
    bar.append(th);
    // Keep focus in the pane: clicks act without moving it.
    bar.addEventListener('mousedown', (e) => e.preventDefault());
    // How many window items fit depends on the bar's width.
    if (typeof ResizeObserver !== 'undefined')
      new ResizeObserver(() => this.renderWindows()).observe(bar);
  }

  update(s: StatusState): void {
    const key = JSON.stringify(s);
    if (key === this.shown) return;
    this.shown = key;
    this.windowState = { root: s.root, windows: s.windows, window: s.window };
    this.renderWindows();
    this.selection.textContent = s.selection ?? '';
    this.selection.hidden = !s.selection;
    this.hint.textContent = s.hint ?? '';
    this.position.textContent = positionText(s);
    this.fileState.textContent = s.readOnly ? '🔒 Read-only' : s.dirty ? '● Modified' : '';
    this.fileState.hidden = !s.readOnly && !s.dirty;
    this.indentation.textContent = s.indentation;
    this.indentation.hidden = s.view === 'preview';
    this.encoding.textContent = s.encoding;
    this.eol.textContent = s.eol;
    this.viewSwitch.textContent = VIEW_LABELS[s.view];
    this.viewSwitch.setAttribute('aria-label', `View: ${VIEW_LABELS[s.view]}`);
    this.sync.textContent = `Sync: ${s.syncScroll ? 'On' : 'Off'}`;
    this.sync.setAttribute('aria-pressed', String(s.syncScroll));
    this.sync.hidden = s.view !== 'split';
    this.theme.textContent = `Theme: ${THEME_LABEL[s.theme]}`;
  }

  /**
   * The window bar (§4.1, §10): every window by name, the current one marked;
   * with too many to fit, a run around the current one and `‹ n` / `n ›`
   * counts of the hidden ones (a click: Switch Window…).
   */
  private renderWindows(): void {
    if (this.drag) return;
    const { root, window: current } = this.windowState;
    // This window first registers after its page starts: never an empty bar.
    let items = this.windowState.windows;
    if (!items.some((w) => w.label === current))
      items = [...items, { label: current, root, title: '', file: null }];
    // Rust's root wins: it can be newer than the list (Open Other Folder…).
    items = items.map((w) => (w.label === current ? { ...w, root } : w));
    const capacity = this.capacity(items.length);
    const key = JSON.stringify([items, current, capacity]);
    if (key === this.windowsShown) return;
    this.windowsShown = key;
    const names = windowNames(items);
    const at = items.findIndex((w) => w.label === current);
    const [start, end] = visibleRange(items.length, at, capacity);
    const nodes: HTMLElement[] = [];
    const count = (n: number, text: string): void => {
      if (!n) return;
      const b = this.button(text, 'window.switch');
      b.classList.add('window-count');
      b.dataset.title = `${n} more window${n === 1 ? '' : 's'} — switch window`;
      nodes.push(b);
    };
    count(start, `‹ ${start}`);
    const several = items.length > 1;
    for (const w of items.slice(start, end)) {
      const mine = w.label === current;
      const b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.className = 'window-item';
      b.classList.toggle('current', mine && several);
      b.textContent = names.get(w.label) ?? '';
      if (mine) b.setAttribute('aria-current', 'true');
      const where = w.root || w.file || 'Untitled';
      const what = mine ? (w.root ? 'reveal' : '') : 'switch to this window';
      b.title = [where, w.title, what].filter(Boolean).join(' — ');
      b.dataset.label = w.label;
      const act = (): void => {
        if (!mine) this.o.focusWindow(w.label);
        else if (w.root) this.o.run('window.revealRoot');
      };
      // A draggable item acts on its pointer release (the drop redraws the
      // bar, so its own click never comes); assistive presses (no pointer,
      // `detail` 0) still click.
      b.addEventListener('click', (e) => {
        if (!several || e.detail === 0) act();
      });
      if (several) this.draggable(b, w.label, start, act);
      nodes.push(b);
    }
    count(items.length - end, `${items.length - end} ›`);
    this.windowBar.replaceChildren(...nodes);
    this.windowBar.classList.toggle('several', several);
    // One window without a root: nothing to show (as before the bar).
    this.windowBar.hidden = !several && !root;
  }

  /** Drag to reorder (§10), as tabs: the bar's order changes in every window. */
  private draggable(b: HTMLElement, label: string, start: number, act: () => void): void {
    b.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.drag = { label, el: b, pointer: e.pointerId, x: e.clientX, moved: false, to: -1, start };
      b.setPointerCapture(e.pointerId);
    });
    b.addEventListener('pointermove', (e) => {
      const d = this.drag;
      if (!d || e.pointerId !== d.pointer) return;
      const dx = e.clientX - d.x;
      if (!d.moved && Math.abs(dx) < DRAG_START) return;
      d.moved = true;
      b.classList.add('dragging');
      b.style.transform = `translateX(${dx}px)`;
      // The drop index: items whose center the pointer passed.
      const others = this.windowItems().filter((el) => el !== b);
      d.to = others.filter((el) => {
        const r = el.getBoundingClientRect();
        return e.clientX > r.left + r.width / 2;
      }).length;
      others.forEach((el, i) => {
        el.classList.toggle('drop-before', i === d.to);
        el.classList.toggle('drop-after', i === others.length - 1 && d.to === others.length);
      });
    });
    const end = (e: PointerEvent, drop: boolean): void => {
      const d = this.drag;
      if (!d || e.pointerId !== d.pointer) return;
      this.drag = null;
      b.classList.remove('dragging');
      b.style.transform = '';
      for (const el of this.windowItems()) el.classList.remove('drop-before', 'drop-after');
      const items = this.windowItems();
      if (drop && d.moved && d.to >= 0 && d.to !== items.indexOf(b)) {
        const to = d.start + d.to;
        this.o.moveWindow(d.label, to);
        // Shown at once; every window's bar follows from Rust.
        const ws = this.windowState.windows.filter((w) => w.label !== d.label);
        const moved = this.windowState.windows.find((w) => w.label === d.label);
        if (moved) ws.splice(to, 0, moved);
        this.windowState = { ...this.windowState, windows: ws };
      }
      if (drop && !d.moved) act();
      // Changes that came during the drag.
      this.windowsShown = '';
      this.renderWindows();
    };
    b.addEventListener('pointerup', (e) => end(e, true));
    b.addEventListener('pointercancel', (e) => end(e, false));
  }

  private windowItems(): HTMLElement[] {
    return [...this.windowBar.querySelectorAll<HTMLElement>('.window-item')];
  }

  /** Window items that fit at their smallest in the bar's share of the status bar. */
  private capacity(n: number): number {
    const width = this.bar.clientWidth;
    if (!width || n < 2) return n;
    const fontSize = parseFloat(getComputedStyle(this.bar).fontSize) || 12;
    // ~0.6 em per character, 12 px of padding, 2 px of gap.
    const item = MIN_ITEM_CH * fontSize * 0.6 + 14;
    const room = width * WINDOW_BAR_SHARE;
    if (n * item <= room) return n;
    const counts = 2 * (3 * fontSize * 0.6 + 14);
    return Math.max(1, Math.floor((room - counts) / item));
  }

  private span(className: string): HTMLElement {
    const el = document.createElement('span');
    el.className = className;
    this.bar.append(el);
    return el;
  }

  private button(label: string, command: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.tabIndex = -1;
    b.textContent = label;
    b.addEventListener('click', () => this.o.run(command));
    b.addEventListener('mouseenter', () => {
      const key = this.o.keyFor(command);
      b.title = key ? `${b.dataset.title ?? label} (${key})` : (b.dataset.title ?? label);
    });
    b.dataset.title = TITLES[command] ?? label;
    return b;
  }
}
