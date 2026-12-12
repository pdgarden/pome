// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { StatusBar, type StatusState } from './statusbar';
import type { WindowItem } from './window-bar';

const state = (o: Partial<StatusState> = {}): StatusState => ({
  hint: null,
  line: 1,
  col: 1,
  selections: 1,
  dirty: false,
  readOnly: false,
  encoding: 'UTF-8',
  eol: 'LF',
  view: 'editor',
  theme: 'auto',
  syncScroll: true,
  indentation: 'Spaces: 2',
  selection: null,
  root: '/x/repo',
  windows: [win('w-1', '/x/repo')],
  window: 'w-1',
  ...o,
});

function win(label: string, root: string): WindowItem {
  return { label, root, title: `t ${label}`, file: null };
}

function make(): {
  bar: HTMLElement;
  sb: StatusBar;
  run: ReturnType<typeof vi.fn>;
  focusWindow: ReturnType<typeof vi.fn>;
} {
  const bar = document.createElement('div');
  const run = vi.fn();
  const focusWindow = vi.fn();
  const sb = new StatusBar(bar, { run, keyFor: () => undefined, viewMenu: vi.fn(), focusWindow });
  return { bar, sb, run, focusWindow };
}

const items = (bar: HTMLElement): HTMLButtonElement[] => [
  ...bar.querySelectorAll<HTMLButtonElement>('.window-bar button'),
];

describe('status bar window bar (§4.1, P1)', () => {
  it('one window: its root, unmarked; a click reveals it', () => {
    const { bar, sb, run } = make();
    sb.update(state());
    expect(items(bar).map((b) => b.textContent)).toEqual(['repo']);
    expect(items(bar)[0]?.classList.contains('current')).toBe(false);
    items(bar)[0]?.click();
    expect(run).toHaveBeenCalledWith('window.revealRoot');
  });

  it('several: opening order, own marked, disambiguated, a click focuses another', () => {
    const { bar, sb, run, focusWindow } = make();
    const windows = [win('w-1', '/a/docs'), win('w-2', '/b/docs'), win('w-3', '/c/notes')];
    sb.update(state({ windows, window: 'w-2', root: '/b/docs' }));
    const shown = items(bar);
    expect(shown.map((b) => b.textContent)).toEqual(['a/docs', 'b/docs', 'notes']);
    expect(shown.map((b) => b.classList.contains('current'))).toEqual([false, true, false]);
    expect(shown[0]?.title).toBe('/a/docs — t w-1 — switch to this window');
    shown[2]?.click();
    expect(focusWindow).toHaveBeenCalledWith('w-3');
    expect(run).not.toHaveBeenCalled();
    // A window closed: the bar follows.
    sb.update(state({ windows: windows.slice(1), window: 'w-2', root: '/b/docs' }));
    expect(items(bar).map((b) => b.textContent)).toEqual(['docs', 'notes']);
  });

  it('a window without a root shows its file, else Untitled', () => {
    const { bar, sb } = make();
    const windows = [win('w-1', '/r'), { ...win('w-2', ''), file: '/x/notes.md' }, win('w-3', '')];
    sb.update(state({ windows, window: 'w-1', root: '/r' }));
    expect(items(bar).map((b) => b.textContent)).toEqual(['r', 'notes.md', 'Untitled']);
  });
});

describe('status bar selection info (§10)', () => {
  it('shows the text bottom left, hidden without one', () => {
    const { bar, sb } = make();
    const el = bar.querySelector<HTMLElement>('.selection');
    sb.update(state());
    expect(el?.hidden).toBe(true);
    sb.update(state({ selection: '12 chars, 2 lines' }));
    expect(el?.hidden).toBe(false);
    expect(el?.textContent).toBe('12 chars, 2 lines');
    // Before the spacer: bottom left, after the window bar.
    expect(bar.children[1]).toBe(el);
  });
});

describe('status bar view switcher (§6, gate G1)', () => {
  it("shows the current view's name; a click opens the views menu", () => {
    const bar = document.createElement('div');
    const run = vi.fn();
    const viewMenu = vi.fn();
    const sb = new StatusBar(bar, { run, keyFor: () => undefined, viewMenu, focusWindow: vi.fn() });
    const item = bar.querySelector<HTMLButtonElement>('button.view-switch');
    sb.update(state());
    expect(item?.textContent).toBe('Editor');
    sb.update(state({ view: 'rich' }));
    expect(item?.textContent).toBe('Rich');
    expect(bar.querySelector('button.zen')).toBeNull();
    item?.click();
    expect(viewMenu).toHaveBeenCalledOnce();
    expect(run).not.toHaveBeenCalled();
  });
});
